import assert from "node:assert/strict";
import { createServer } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import test from "node:test";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import Shipment from "../src/models/Shipment.js";
import ShipmentException from "../src/models/ShipmentException.js";
import User from "../src/models/User.js";

test("MongoDB-backed auth, shipment, exception, report, and concurrency workflows", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "integration-test-secret-with-at-least-32-bytes";
  let mongo;
  let server;

  try {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), {
      dbName: `cargoloop_test_${Date.now()}`
    });
    await Promise.all([User.init(), Shipment.init(), ShipmentException.init()]);

    const [admin, agent, secondAgent] = await Promise.all([
      User.createWithPassword({ name: "Admin", email: "admin@test.invalid", password: "admin-password", role: "admin" }),
      User.createWithPassword({ name: "Agent One", email: "agent@test.invalid", password: "agent-password" }),
      User.createWithPassword({ name: "Agent Two", email: "second-agent@test.invalid", password: "second-password" })
    ]);
    const tokens = new Map([
      [admin.id, createAccessToken(admin.id, 0)],
      [agent.id, createAccessToken(agent.id, 0)],
      [secondAgent.id, createAccessToken(secondAgent.id, 0)]
    ]);

    server = createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    async function request(path, { user = agent, method = "GET", body, headers = {} } = {}) {
      const requestHeaders = { ...headers };
      if (user) requestHeaders.Cookie = `cargoloop_session=${tokens.get(user.id)}`;
      if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
      const response = await fetch(`${origin}${path}`, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const isJson = response.headers.get("content-type")?.includes("application/json");
      return { response, payload: isJson ? await response.json() : await response.text() };
    }

    await t.test("database readiness is reported only when MongoDB responds", async () => {
      const health = await request("/api/health", { user: null });
      assert.equal(health.response.status, 200);
      assert.deepEqual(health.payload.data, { status: "ok", database: "connected" });
    });

    await t.test("authentication protects roles and avoids account enumeration", async () => {
      const current = await request("/api/auth/me", { user: agent });
      assert.equal(current.response.status, 200);
      assert.equal(current.payload.data.user.email, "agent@test.invalid");

      const denied = await request("/api/shipments", {
        user: agent,
        method: "POST",
        body: {}
      });
      assert.equal(denied.response.status, 403);

      const unknownAccount = await request("/api/auth/login", {
        user: null,
        method: "POST",
        body: { email: "missing@test.invalid", password: "wrong-password" }
      });
      const wrongPassword = await request("/api/auth/login", {
        user: null,
        method: "POST",
        body: { email: "agent@test.invalid", password: "wrong-password" }
      });
      assert.equal(unknownAccount.response.status, 401);
      assert.deepEqual(unknownAccount.payload.error, wrongPassword.payload.error);
    });

    let shipmentId;
    await t.test("shipment creation, tracking transitions, and unique indexes work", async () => {
      const created = await request("/api/shipments", {
        user: admin,
        method: "POST",
        body: {
          origin: "Mumbai",
          destination: "Delhi",
          senderName: "Sender",
          recipientName: "Recipient"
        }
      });
      assert.equal(created.response.status, 201);
      shipmentId = created.payload.data.shipment._id;

      const pickedUp = await request(`/api/shipments/${shipmentId}/milestones`, {
        user: agent,
        method: "POST",
        body: { status: "picked_up", description: "Collected" }
      });
      assert.equal(pickedUp.response.status, 201);

      const skippedStatus = await request(`/api/shipments/${shipmentId}/milestones`, {
        user: agent,
        method: "POST",
        body: { status: "delivered", description: "Invalid skipped transition" }
      });
      assert.equal(skippedStatus.response.status, 409);

      const shipmentIndexes = await Shipment.collection.indexes();
      assert.ok(shipmentIndexes.some((index) => index.name === "trackingNumber_1" && index.unique));
      const exceptionIndexes = await ShipmentException.collection.indexes();
      assert.ok(exceptionIndexes.some((index) => index.key.assignedTo === 1 && index.key.status === 1));
    });

    let assignedExceptionId;
    await t.test("assignment, investigation, reopen, and latest-resolution reports are correct", async () => {
      const created = await request("/api/exceptions", {
        user: agent,
        method: "POST",
        body: {
          shipmentId,
          category: "delay",
          priority: "high",
          description: "Shipment is delayed"
        }
      });
      assert.equal(created.response.status, 201);
      assignedExceptionId = created.payload.data.exception._id;
      assert.equal(String(created.payload.data.exception.assignedTo._id), agent.id);
      await ShipmentException.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(assignedExceptionId) },
        { $set: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } }
      );

      const assigned = await request(`/api/exceptions/${assignedExceptionId}/assignment`, {
        user: admin,
        method: "PATCH",
        body: { assignedTo: secondAgent.id }
      });
      assert.equal(assigned.response.status, 200);

      const deniedForFormerAssignee = await request(`/api/exceptions/${assignedExceptionId}/notes`, {
        user: agent,
        method: "POST",
        body: { note: "No longer assigned" }
      });
      assert.equal(deniedForFormerAssignee.response.status, 404);

      const note = await request(`/api/exceptions/${assignedExceptionId}/notes`, {
        user: secondAgent,
        method: "POST",
        body: { note: "Contacted the carrier" }
      });
      assert.equal(note.response.status, 201);

      for (const [status, extra] of [
        ["investigating", {}],
        ["resolved", { correctiveAction: "Carrier rerouted package" }],
        ["open", {}]
      ]) {
        const result = await request(`/api/exceptions/${assignedExceptionId}/status`, {
          user: secondAgent,
          method: "POST",
          body: { status, note: `Update ${status}`, ...extra }
        });
        assert.equal(result.response.status, 200);
      }

      const reopenedReport = await request("/api/reports", { user: secondAgent });
      assert.deepEqual(reopenedReport.payload.data.resolutionPerformance, []);

      for (const [status, extra] of [
        ["investigating", {}],
        ["resolved", { correctiveAction: "Carrier rerouted package again" }]
      ]) {
        const result = await request(`/api/exceptions/${assignedExceptionId}/status`, {
          user: secondAgent,
          method: "POST",
          body: { status, note: `Update ${status}`, ...extra }
        });
        assert.equal(result.response.status, 200);
      }

      const agentReport = await request("/api/reports", { user: secondAgent });
      assert.deepEqual(agentReport.payload.data.resolutionPerformance.map((row) => row.resolutions), [1]);
      assert.ok(Math.abs(agentReport.payload.data.resolutionPerformance[0].averageResolutionHours - 2) < 0.01);
      assert.deepEqual(agentReport.payload.data.categoryBreakdown.map((row) => row._id), ["delay"]);

      const other = await request("/api/exceptions", {
        user: agent,
        method: "POST",
        body: {
          shipmentId,
          category: "damage",
          priority: "medium",
          description: "Separate agent exception"
        }
      });
      assert.equal(other.response.status, 201);

      const agentCsv = await request("/api/reports/exceptions.csv", { user: secondAgent });
      assert.match(agentCsv.payload, /Shipment is delayed/);
      assert.doesNotMatch(agentCsv.payload, /Separate agent exception/);
      const adminCsv = await request("/api/reports/exceptions.csv", { user: admin });
      assert.match(adminCsv.payload, /Separate agent exception/);

      const adminReport = await request("/api/reports", { user: admin });
      assert.deepEqual(
        adminReport.payload.data.categoryBreakdown.map((row) => row._id).sort(),
        ["damage", "delay"]
      );
    });

    await t.test("optimistic concurrency rejects writes based on stale documents", async () => {
      const firstRead = await Shipment.findById(shipmentId);
      const staleRead = await Shipment.findById(shipmentId);
      firstRead.destination = "Pune";
      await firstRead.save();
      staleRead.senderName = "Changed by stale writer";
      await assert.rejects(staleRead.save(), { name: "VersionError" });
    });
  } finally {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await mongoose.disconnect();
    await mongo?.stop();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
