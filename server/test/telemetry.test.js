import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { io as createSocketClient } from "socket.io-client";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";
import VehicleTelemetry from "../src/models/VehicleTelemetry.js";
import { closeSocketServer, initSocketServer } from "../src/realtime/socket.js";
import { parseTraccarPayload } from "../src/validation/telemetry.js";

test("parseTraccarPayload normalizes native Traccar format and converts knots to km/h", () => {
  const parsed = parseTraccarPayload({
    device: { uniqueId: "  TEL-920-001  " },
    position: {
      latitude: 19.076,
      longitude: 72.8777,
      speed: 20,
      course: 180,
      fixTime: "2026-12-22T05:00:00.000Z",
      attributes: { ignition: true }
    }
  });

  assert.equal(parsed.gpsDeviceId, "TEL-920-001");
  assert.equal(parsed.latitude, 19.076);
  assert.equal(parsed.longitude, 72.8777);
  assert.equal(parsed.speedKmh, 37.04);
  assert.equal(parsed.heading, 180);
  assert.equal(parsed.ignition, true);
  assert.equal(parsed.recordedAt.toISOString(), "2026-12-22T05:00:00.000Z");
});

test("parseTraccarPayload rejects out-of-range coordinates and missing device id", () => {
  assert.throws(
    () => parseTraccarPayload({ uniqueId: "DEV-1", latitude: 95, longitude: 72 }),
    { status: 400, code: "INVALID_INPUT" }
  );
  assert.throws(
    () => parseTraccarPayload({ latitude: 19, longitude: 72 }),
    { status: 400, code: "INVALID_INPUT" }
  );
});

test("Traccar webhook, telemetry endpoints, and authenticated Socket.IO broadcast", async () => {
  process.env.JWT_SECRET = "test-jwt-secret-that-is-at-least-32-bytes-long";
  process.env.TRACCAR_WEBHOOK_SECRET = "traccar-test-secret-1234";

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const httpServer = createServer(app);
  initSocketServer(httpServer, { clientOrigin: "http://localhost:5173" });
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${httpServer.address().port}`;

  try {
    const user = await User.create({
      name: "Dispatcher",
      email: "dispatcher@example.com",
      passwordHash: "hash-placeholder",
      role: "admin",
      sessionVersion: 1
    });
    const token = createAccessToken(user._id, user.sessionVersion);

    const vehicle = await Vehicle.create({
      unitCode: "TRK-101",
      licensePlate: "MH01AB1234",
      type: "box_truck",
      capacityKg: 5000,
      homeHub: "Mumbai Hub",
      gpsDeviceId: "867530900000001"
    });

    // 1. Rejects missing/wrong Traccar webhook secret
    const unauthorizedWebhook = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uniqueId: "867530900000001", latitude: 19.076, longitude: 72.8777 })
    });
    assert.equal(unauthorizedWebhook.status, 401);

    // 2. Ignores unregistered device cleanly
    const unknownDevice = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Traccar-Secret": "traccar-test-secret-1234"
      },
      body: JSON.stringify({ uniqueId: "UNKNOWN-IMEI", latitude: 19.076, longitude: 72.8777 })
    });
    assert.equal(unknownDevice.status, 200);
    assert.equal((await unknownDevice.json()).data.ignored, true);

    // 3. Rejects unauthenticated Socket.IO connection
    await assert.rejects(
      () => new Promise((resolve, reject) => {
        const unauthSocket = createSocketClient(origin, {
          path: "/api/socket.io",
          transports: ["websocket"]
        });
        unauthSocket.on("connect", () => {
          unauthSocket.close();
          resolve();
        });
        unauthSocket.on("connect_error", (err) => {
          unauthSocket.close();
          reject(err);
        });
      }),
      /UNAUTHENTICATED/
    );

    // 4. Connects authenticated Socket.IO client and receives live vehicle:location event
    const socket = createSocketClient(origin, {
      path: "/api/socket.io",
      transports: ["websocket"],
      auth: { token }
    });
    await new Promise((resolve, reject) => {
      socket.on("connect", resolve);
      socket.on("connect_error", reject);
    });

    const locationEventPromise = new Promise((resolve) => {
      socket.once("vehicle:location", resolve);
    });

    const webhookRes = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Traccar-Secret": "traccar-test-secret-1234"
      },
      body: JSON.stringify({
        device: { uniqueId: "867530900000001" },
        position: {
          latitude: 19.076,
          longitude: 72.8777,
          speed: 10,
          course: 90,
          attributes: { ignition: true }
        }
      })
    });
    assert.equal(webhookRes.status, 200);
    const webhookBody = await webhookRes.json();
    assert.equal(webhookBody.data.ignored, false);
    assert.equal(webhookBody.data.telemetry.speedKmh, 18.52);

    const socketPayload = await locationEventPromise;
    assert.equal(socketPayload.unitCode, "TRK-101");
    assert.equal(socketPayload.latitude, 19.076);
    assert.equal(socketPayload.longitude, 72.8777);
    socket.close();

    // 5. Verify DB state and REST query endpoints
    const updatedVehicle = await Vehicle.findById(vehicle._id).lean();
    assert.deepEqual(updatedVehicle.lastLocation.coordinates, [72.8777, 19.076]);
    assert.equal(await VehicleTelemetry.countDocuments({ vehicle: vehicle._id }), 1);

    const liveListRes = await fetch(`${origin}/api/telemetry/vehicles`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(liveListRes.status, 200);
    const liveListBody = await liveListRes.json();
    assert.equal(liveListBody.data.vehicles.length, 1);

    const historyRes = await fetch(`${origin}/api/telemetry/vehicles/${vehicle._id}/history`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(historyRes.status, 200);
    const historyBody = await historyRes.json();
    assert.equal(historyBody.data.points.length, 1);
  } finally {
    delete process.env.TRACCAR_WEBHOOK_SECRET;
    await closeSocketServer();
    if (httpServer.listening) {
      await new Promise((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await mongoose.disconnect();
    await mongod.stop();
  }
});
