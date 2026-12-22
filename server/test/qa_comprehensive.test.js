import assert from "node:assert/strict";
import { createServer } from "node:http";
import jwt from "jsonwebtoken";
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
import ShipmentException from "../src/models/ShipmentException.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";

test("Phase 8 Comprehensive QA: Auth lifecycle, RBAC matrix, empty datasets, search, DB integrity, and security", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "qa-comprehensive-secret-with-at-least-32-bytes";
  let mongo;
  let server;

  try {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), { dbName: `cargoloop_qa_${Date.now()}` });
    await Promise.all([
      User.init(),
      Customer.init(),
      Order.init(),
      Vehicle.init(),
      Driver.init(),
      Dispatch.init(),
      Shipment.init(),
      ShipmentException.init(),
      ProofOfDelivery.init(),
      AuditLog.init()
    ]);

    const [admin, agent] = await Promise.all([
      User.createWithPassword({ name: "QA Admin", email: "qa-admin@test.invalid", password: "admin-password-123", role: "admin" }),
      User.createWithPassword({ name: "QA Agent", email: "qa-agent@test.invalid", password: "agent-password-123" })
    ]);

    server = createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;

    async function request(path, { cookie, method = "GET", body } = {}) {
      const headers = {};
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(`${origin}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const isJson = response.headers.get("content-type")?.includes("application/json");
      return { response, payload: isJson ? await response.json() : await response.text() };
    }

    const adminCookie = `cargoloop_session=${createAccessToken(admin.id, 0)}`;
    const agentCookie = `cargoloop_session=${createAccessToken(agent.id, 0)}`;

    await t.test("empty dataset behavior for dashboard, reports, and CSV export", async () => {
      const dash = await request("/api/dashboard", { cookie: adminCookie });
      assert.equal(dash.response.status, 200);
      assert.equal(dash.payload.data.totalShipments, 0);
      assert.equal(dash.payload.data.controlTower.deliveredToday, 0);
      assert.deepEqual(dash.payload.data.controlTower.atRiskQueue, []);

      const rep = await request("/api/reports", { cookie: adminCookie });
      assert.equal(rep.response.status, 200);
      assert.equal(rep.payload.data.deliveryPerformance.onTimeRate, 0);
      assert.deepEqual(rep.payload.data.shipmentStatusDistribution, []);

      const csv = await request("/api/reports/exceptions.csv", { cookie: adminCookie });
      assert.equal(csv.response.status, 200);
      assert.match(csv.payload, /^"Tracking number"/);
    });

    await t.test("registration, login cookie attributes, logout sessionVersion invalidation, and expired JWT rejection", async () => {
      const reg = await request("/api/auth/register", {
        method: "POST",
        body: { name: "New Agent", email: "new-agent@test.invalid", password: "password1234" }
      });
      assert.equal(reg.response.status, 201);
      assert.equal(reg.payload.data.user.role, "agent");
      assert.equal(reg.payload.data.user.passwordHash, undefined);
      assert.equal(reg.payload.data.user.sessionVersion, undefined);

      const setCookie = reg.response.headers.get("set-cookie");
      assert.ok(setCookie?.includes("HttpOnly"));
      assert.ok(setCookie?.includes("SameSite=Strict"));
      const sessionPair = setCookie.split(";")[0];

      const meBeforeLogout = await request("/api/auth/me", { cookie: sessionPair });
      assert.equal(meBeforeLogout.response.status, 200);

      const logoutRes = await request("/api/auth/logout", { cookie: sessionPair, method: "POST" });
      assert.equal(logoutRes.response.status, 200);

      const meAfterLogout = await request("/api/auth/me", { cookie: sessionPair });
      assert.equal(meAfterLogout.response.status, 401);

      const expiredToken = jwt.sign(
        { sub: admin.id, sessionVersion: 0 },
        process.env.JWT_SECRET,
        { algorithm: "HS256", expiresIn: -10, issuer: "cargoloop" }
      );
      const expiredRes = await request("/api/auth/me", { cookie: `cargoloop_session=${expiredToken}` });
      assert.equal(expiredRes.response.status, 401);
    });

    await t.test("RBAC matrix blocks agent access to all admin-only endpoints", async () => {
      const dummyId = new mongoose.Types.ObjectId().toString();
      const adminOnlyCalls = [
        ["POST", "/api/shipments", {}],
        ["PATCH", `/api/shipments/${dummyId}`, {}],
        ["PATCH", `/api/exceptions/${dummyId}/assignment`, {}],
        ["GET", "/api/users/agents", undefined],
        ["POST", "/api/customers", {}],
        ["PATCH", `/api/customers/${dummyId}`, {}],
        ["POST", "/api/orders", {}],
        ["PATCH", `/api/orders/${dummyId}`, {}],
        ["POST", `/api/orders/${dummyId}/shipments`, {}],
        ["POST", "/api/fleet/vehicles", {}],
        ["PATCH", `/api/fleet/vehicles/${dummyId}`, {}],
        ["POST", "/api/fleet/drivers", {}],
        ["PATCH", `/api/fleet/drivers/${dummyId}`, {}],
        ["POST", "/api/dispatches", {}],
        ["PATCH", `/api/dispatches/${dummyId}`, {}],
        ["GET", "/api/audit-logs", undefined]
      ];

      for (const [method, path, body] of adminOnlyCalls) {
        const res = await request(path, { cookie: agentCookie, method, body });
        assert.equal(res.response.status, 403, `Agent should receive 403 for ${method} ${path}`);
      }
    });

    await t.test("shipment edit, search, pagination, invalid IDs, and dispatch in-progress lock", async () => {
      const s1 = await request("/api/shipments", {
        cookie: adminCookie,
        method: "POST",
        body: { origin: "Seattle", destination: "Portland", senderName: "Sender A", recipientName: "Recipient A" }
      });
      assert.equal(s1.response.status, 201);
      const shipmentId = s1.payload.data.shipment._id;
      const tracking = s1.payload.data.shipment.trackingNumber;

      const updated = await request(`/api/shipments/${shipmentId}`, {
        cookie: adminCookie,
        method: "PATCH",
        body: { destination: "Tacoma", serviceLevel: "express" }
      });
      assert.equal(updated.response.status, 200);
      assert.equal(updated.payload.data.shipment.destination, "Tacoma");

      const searchByTracking = await request(`/api/shipments?q=${tracking.slice(0, 6)}`, { cookie: agentCookie });
      assert.equal(searchByTracking.response.status, 200);
      assert.equal(searchByTracking.payload.data.shipments.length, 1);

      const badId = await request("/api/shipments/not-a-valid-id", { cookie: agentCookie });
      assert.equal(badId.response.status, 400);
      assert.equal(badId.payload.error.code, "INVALID_ID");

      const v = await request("/api/fleet/vehicles", {
        cookie: adminCookie,
        method: "POST",
        body: { unitCode: "QA-TRK-1", licensePlate: "QA-111", type: "van", capacityKg: 1500, homeHub: "Seattle" }
      });
      const d = await request("/api/fleet/drivers", {
        cookie: adminCookie,
        method: "POST",
        body: { employeeCode: "QA-DRV-1", fullName: "QA Driver", phone: "555-0199", licenseNumber: "QA-LIC-1" }
      });
      const disp = await request("/api/dispatches", {
        cookie: adminCookie,
        method: "POST",
        body: {
          vehicleId: v.payload.data.vehicle._id,
          driverId: d.payload.data.driver._id,
          shipmentIds: [shipmentId],
          routeLabel: "I-5 South",
          plannedDeparture: new Date().toISOString()
        }
      });
      const dispatchId = disp.payload.data.dispatch._id;
      await request(`/api/dispatches/${dispatchId}/status`, {
        cookie: adminCookie,
        method: "POST",
        body: { status: "in_progress" }
      });

      const lockedUpdate = await request(`/api/dispatches/${dispatchId}`, {
        cookie: adminCookie,
        method: "PATCH",
        body: { vehicleId: new mongoose.Types.ObjectId().toString() }
      });
      assert.equal(lockedUpdate.response.status, 409);
      assert.equal(lockedUpdate.payload.error.code, "DISPATCH_IN_PROGRESS");

      const publicTrack = await request(`/api/public/track/${tracking}`);
      assert.equal(publicTrack.response.status, 200);
      assert.equal(publicTrack.payload.data.tracking.trackingNumber, tracking);
      assert.equal(publicTrack.payload.data.tracking.senderName, undefined);
      assert.equal(publicTrack.payload.data.tracking.recipientName, undefined);

      const badTrack = await request("/api/public/track/INVALID");
      assert.equal(badTrack.response.status, 400);
      assert.equal(badTrack.payload.error.code, "INVALID_TRACKING_NUMBER");

      const missingTrack = await request("/api/public/track/CL-FFFFFFFFFFFF");
      assert.equal(missingTrack.response.status, 404);

      const lateShipment = await request("/api/shipments", {
        cookie: adminCookie,
        method: "POST",
        body: {
          origin: "Chicago",
          destination: "Detroit",
          senderName: "Sender Late",
          recipientName: "Recipient Late",
          expectedDelivery: new Date(Date.now() - 5 * 3600000).toISOString()
        }
      });
      assert.equal(lateShipment.response.status, 201);

      const fleetMap = await request("/api/fleet/map", { cookie: adminCookie });
      assert.equal(fleetMap.response.status, 200);
      assert.equal(fleetMap.payload.data.positionSource, "milestone_corridor_estimate");
      assert.ok(fleetMap.payload.data.routes.length >= 1);
      assert.ok(fleetMap.payload.data.routes[0].origin.lat);
      assert.ok(fleetMap.payload.data.routes[0].destination.lat);

      const notifRes = await request("/api/notifications", { cookie: adminCookie });
      assert.equal(notifRes.response.status, 200);
      assert.ok(notifRes.payload.data.summary.lateShipments >= 1);
      assert.ok(notifRes.payload.data.notifications.some((n) => n.type === "shipment_late"));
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
