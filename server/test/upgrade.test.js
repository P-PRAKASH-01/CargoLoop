import assert from "node:assert/strict";
import { createServer } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import test from "node:test";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import AuditLog from "../src/models/AuditLog.js";
import Customer from "../src/models/Customer.js";
import Dispatch from "../src/models/Dispatch.js";
import Driver from "../src/models/Driver.js";
import Order from "../src/models/Order.js";
import ProofOfDelivery from "../src/models/ProofOfDelivery.js";
import Shipment from "../src/models/Shipment.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";

test("Control Tower upgrade: customers, orders, fleet, dispatch, POD, analytics, audit logs, and error masking", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "upgrade-test-secret-with-at-least-32-bytes";
  let mongo;
  let server;

  try {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), { dbName: `cargoloop_upgrade_${Date.now()}` });
    await Promise.all([
      User.init(),
      Customer.init(),
      Order.init(),
      Vehicle.init(),
      Driver.init(),
      Dispatch.init(),
      Shipment.init(),
      ProofOfDelivery.init(),
      AuditLog.init()
    ]);

    const [admin, agent] = await Promise.all([
      User.createWithPassword({ name: "Control Admin", email: "ct-admin@test.invalid", password: "admin-password-123", role: "admin" }),
      User.createWithPassword({ name: "Ops Agent", email: "ct-agent@test.invalid", password: "agent-password-123" })
    ]);
    const tokens = new Map([
      [admin.id, createAccessToken(admin.id, 0)],
      [agent.id, createAccessToken(agent.id, 0)]
    ]);

    server = createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;

    async function request(path, { user = admin, method = "GET", body, rawBody } = {}) {
      const headers = {};
      if (user) headers.Cookie = `cargoloop_session=${tokens.get(user.id)}`;
      if (body !== undefined || rawBody !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(`${origin}${path}`, {
        method,
        headers,
        body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body)
      });
      const isJson = response.headers.get("content-type")?.includes("application/json");
      return { response, payload: isJson ? await response.json() : await response.text() };
    }

    await t.test("errorHandler masks malformed JSON and duplicate key details", async () => {
      const badJson = await request("/api/customers", { method: "POST", rawBody: "{bad json" });
      assert.equal(badJson.response.status, 400);
      assert.equal(badJson.payload.error.code, "INVALID_JSON");

      const firstReg = await request("/api/auth/register", {
        user: null,
        method: "POST",
        body: { name: "Dup User", email: "dup@test.invalid", password: "password123" }
      });
      assert.equal(firstReg.response.status, 201);

      const dupReg = await request("/api/auth/register", {
        user: null,
        method: "POST",
        body: { name: "Dup User", email: "dup@test.invalid", password: "password123" }
      });
      assert.equal(dupReg.response.status, 409);
      assert.equal(dupReg.payload.error.code, "DUPLICATE_RESOURCE");
      assert.doesNotMatch(dupReg.payload.error.message, /E11000|collection|index/i);
    });

    let customerId;
    let orderId;
    let shipmentId;
    let vehicleId;
    let driverId;
    let dispatchId;

    await t.test("customer and order creation, RBAC, and order-to-shipment generation", async () => {
      const denied = await request("/api/customers", {
        user: agent,
        method: "POST",
        body: { companyName: "No", contactName: "No", email: "no@test.invalid" }
      });
      assert.equal(denied.response.status, 403);

      const cust = await request("/api/customers", {
        method: "POST",
        body: {
          companyName: "Acme Freight",
          contactName: "Sam Carter",
          email: "sam@acme.invalid",
          slaTier: "enterprise"
        }
      });
      assert.equal(cust.response.status, 201);
      customerId = cust.payload.data.customer._id;

      const ord = await request("/api/orders", {
        method: "POST",
        body: {
          customerId,
          origin: "Chicago",
          destination: "Detroit",
          priority: "high",
          items: [{ sku: "SKU-1", description: "Gearbox", quantity: 2, weightKg: 25 }]
        }
      });
      assert.equal(ord.response.status, 201);
      orderId = ord.payload.data.order._id;

      const gen = await request(`/api/orders/${orderId}/shipments`, { method: "POST", body: {} });
      assert.equal(gen.response.status, 201);
      shipmentId = gen.payload.data.shipment._id;
      assert.equal(gen.payload.data.shipment.weightKg, 50);
      assert.equal(gen.payload.data.order.status, "in_fulfillment");
    });

    await t.test("fleet, driver, dispatch assignment, and state transitions", async () => {
      const v = await request("/api/fleet/vehicles", {
        method: "POST",
        body: { unitCode: "TRK-77", licensePlate: "IL-7700", type: "box_truck", capacityKg: 4000, homeHub: "Chicago" }
      });
      assert.equal(v.response.status, 201);
      vehicleId = v.payload.data.vehicle._id;

      const d = await request("/api/fleet/drivers", {
        method: "POST",
        body: { employeeCode: "DRV-77", fullName: "Alex Mercer", phone: "+1-555-7777", licenseNumber: "CDL-777" }
      });
      assert.equal(d.response.status, 201);
      driverId = d.payload.data.driver._id;

      const disp = await request("/api/dispatches", {
        method: "POST",
        body: {
          vehicleId,
          driverId,
          shipmentIds: [shipmentId],
          routeLabel: "I-94 Express",
          plannedDeparture: new Date().toISOString()
        }
      });
      assert.equal(disp.response.status, 201);
      dispatchId = disp.payload.data.dispatch._id;

      const start = await request(`/api/dispatches/${dispatchId}/status`, {
        user: agent,
        method: "POST",
        body: { status: "in_progress" }
      });
      assert.equal(start.response.status, 200);
      assert.equal((await Vehicle.findById(vehicleId)).status, "on_route");
      assert.equal((await Driver.findById(driverId)).status, "on_duty");

      const complete = await request(`/api/dispatches/${dispatchId}/status`, {
        user: agent,
        method: "POST",
        body: { status: "completed" }
      });
      assert.equal(complete.response.status, 200);
      assert.equal((await Vehicle.findById(vehicleId)).status, "available");
      assert.equal((await Driver.findById(driverId)).status, "available");
    });

    await t.test("POD recording, Control Tower dashboard, analytics, CSV, and audit logs", async () => {
      for (const status of ["picked_up", "in_transit", "out_for_delivery"]) {
        const res = await request(`/api/shipments/${shipmentId}/milestones`, {
          user: agent,
          method: "POST",
          body: { status, description: `Moved to ${status}` }
        });
        assert.equal(res.response.status, 201);
      }

      const pod = await request(`/api/shipments/${shipmentId}/pod`, {
        user: agent,
        method: "POST",
        body: { recipientName: "Dock Supervisor", condition: "intact", signatureRef: "SIG-001" }
      });
      assert.equal(pod.response.status, 201);
      assert.equal(pod.payload.data.shipment.status, "delivered");

      const dupPod = await request(`/api/shipments/${shipmentId}/pod`, {
        user: agent,
        method: "POST",
        body: { recipientName: "Dock Supervisor", condition: "intact" }
      });
      assert.equal(dupPod.response.status, 409);

      const dash = await request("/api/dashboard");
      assert.equal(dash.response.status, 200);
      assert.equal(dash.payload.data.controlTower.deliveredToday, 1);

      const reports = await request("/api/reports");
      assert.equal(reports.response.status, 200);
      assert.equal(reports.payload.data.deliveryPerformance.totalDelivered, 1);
      assert.equal(reports.payload.data.deliveryPerformance.onTimeRate, 100);

      const csv = await request("/api/reports/shipments.csv");
      assert.equal(csv.response.status, 200);
      assert.match(csv.payload, /Tracking number/);

      const agentAudit = await request("/api/audit-logs", { user: agent });
      assert.equal(agentAudit.response.status, 403);

      const adminAudit = await request("/api/audit-logs", { user: admin });
      assert.equal(adminAudit.response.status, 200);
      assert.ok(adminAudit.payload.data.logs.length >= 5);
    });
  } finally {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
    await mongoose.disconnect();
    await mongo?.stop();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
