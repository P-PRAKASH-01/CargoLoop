import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { io as createSocketClient } from "socket.io-client";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import Dispatch from "../src/models/Dispatch.js";
import Driver from "../src/models/Driver.js";
import GeofenceEvent from "../src/models/GeofenceEvent.js";
import Shipment from "../src/models/Shipment.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";
import { closeSocketServer, initSocketServer } from "../src/realtime/socket.js";
import { distanceMetersBetween, evaluateVehicleGeofences } from "../src/utils/geofence.js";

test("distanceMetersBetween computes accurate great-circle distances", () => {
  assert.equal(distanceMetersBetween(19.076, 72.8777, 19.076, 72.8777), 0);

  const shortHop = distanceMetersBetween(19.076, 72.8777, 19.077, 72.878);
  assert.ok(shortHop > 100 && shortHop < 150, `Expected ~115m, got ${shortHop}`);

  const mumbaiToPune = distanceMetersBetween(19.076, 72.8777, 18.5204, 73.8567);
  assert.ok(mumbaiToPune > 115_000 && mumbaiToPune < 130_000, `Expected ~120km, got ${mumbaiToPune}`);
});

test("Traccar ping inside destination geofence triggers idempotent arrival and status transition", async () => {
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
      name: "Control Tower Admin",
      email: "admin-geo@example.com",
      passwordHash: "hash-placeholder",
      role: "admin",
      sessionVersion: 1
    });
    const token = createAccessToken(user._id, user.sessionVersion);

    const vehicle = await Vehicle.create({
      unitCode: "TRK-202",
      licensePlate: "MH02CD5678",
      type: "box_truck",
      capacityKg: 8000,
      status: "on_route",
      homeHub: "Pune",
      gpsDeviceId: "TEL-920-GEO-01"
    });

    const driver = await Driver.create({
      employeeCode: "DRV-202",
      fullName: "Ravi Kumar",
      phone: "+919876543210",
      licenseNumber: "MH02-2020-001",
      status: "on_duty",
      assignedVehicle: vehicle._id
    });

    const shipment = await Shipment.create({
      origin: "Pune",
      destination: "Mumbai",
      senderName: "Acme Sender",
      recipientName: "Mumbai Depot",
      status: "in_transit",
      destinationGeofence: {
        center: { type: "Point", coordinates: [72.8777, 19.076] },
        radiusMeters: 500,
        enteredAt: null
      },
      createdBy: user._id
    });

    const dispatch = await Dispatch.create({
      vehicle: vehicle._id,
      driver: driver._id,
      shipments: [shipment._id],
      routeLabel: "Pune -> Mumbai",
      plannedDeparture: new Date(),
      actualDeparture: new Date(),
      status: "in_progress",
      createdBy: user._id
    });
    shipment.dispatch = dispatch._id;
    await shipment.save();

    const socket = createSocketClient(origin, {
      path: "/api/socket.io",
      transports: ["websocket"],
      auth: { token }
    });
    await new Promise((resolve, reject) => {
      socket.on("connect", resolve);
      socket.on("connect_error", reject);
    });

    // 1. Ping outside 500m radius (~4.9 km away)
    const outsideRes = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Traccar-Secret": "traccar-test-secret-1234"
      },
      body: JSON.stringify({
        uniqueId: "TEL-920-GEO-01",
        latitude: 19.12,
        longitude: 72.8777
      })
    });
    assert.equal(outsideRes.status, 200);
    assert.deepEqual((await outsideRes.json()).data.geofenceEvents, []);
    assert.equal(await GeofenceEvent.countDocuments(), 0);
    assert.equal((await Shipment.findById(shipment._id).lean()).status, "in_transit");

    // 1b. Inaccurate ping inside radius (accuracy 2000m > 500m radius) must NOT trigger arrival
    const inaccurateRes = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Traccar-Secret": "traccar-test-secret-1234"
      },
      body: JSON.stringify({
        uniqueId: "TEL-920-GEO-01",
        latitude: 19.077,
        longitude: 72.878,
        accuracy: 2000,
        fixTime: new Date(Date.now() - 30_000).toISOString()
      })
    });
    assert.equal(inaccurateRes.status, 200);
    assert.deepEqual((await inaccurateRes.json()).data.geofenceEvents, []);
    assert.equal(await GeofenceEvent.countDocuments(), 0);

    // 2. Ping inside 500m radius (~115m away)
    const geofencePromise = new Promise((resolve) => {
      socket.once("geofence:entered", resolve);
    });

    const insideRes = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Traccar-Secret": "traccar-test-secret-1234"
      },
      body: JSON.stringify({
        uniqueId: "TEL-920-GEO-01",
        latitude: 19.077,
        longitude: 72.878
      })
    });
    assert.equal(insideRes.status, 200);
    const insideBody = await insideRes.json();
    assert.equal(insideBody.data.geofenceEvents.length, 1);
    assert.equal(insideBody.data.geofenceEvents[0].status, "out_for_delivery");
    assert.equal(insideBody.data.geofenceEvents[0].statusTransitioned, true);

    const socketEvent = await geofencePromise;
    assert.equal(socketEvent.trackingNumber, shipment.trackingNumber);
    assert.equal(socketEvent.eventType, "entered");
    assert.equal(socketEvent.status, "out_for_delivery");
    socket.close();

    // 3. Repeat ping inside radius must be idempotent
    const repeatRes = await fetch(`${origin}/api/telemetry/traccar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Traccar-Secret": "traccar-test-secret-1234"
      },
      body: JSON.stringify({
        uniqueId: "TEL-920-GEO-01",
        latitude: 19.0761,
        longitude: 72.8778
      })
    });
    assert.equal(repeatRes.status, 200);
    assert.deepEqual((await repeatRes.json()).data.geofenceEvents, []);
    assert.equal(await GeofenceEvent.countDocuments(), 1);

    const updatedShipment = await Shipment.findById(shipment._id).lean();
    assert.equal(updatedShipment.status, "out_for_delivery");
    assert.ok(updatedShipment.destinationGeofence.enteredAt);
    assert.equal(updatedShipment.milestones.length, 1);

    // 4. Verify geofence events query endpoint
    const eventsRes = await fetch(`${origin}/api/telemetry/geofences/events`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(eventsRes.status, 200);
    const eventsBody = await eventsRes.json();
    assert.equal(eventsBody.data.events.length, 1);
    assert.equal(eventsBody.data.events[0].shipment.trackingNumber, shipment.trackingNumber);

    // 5. Geofence-triggered SMS failure must keep OTP required (never silently optional)
    //    and pre-existing GeofenceEvent with enteredAt=null must recover cleanly
    const shipmentOtpFail = await Shipment.create({
      origin: "Pune",
      destination: "Mumbai",
      senderName: "Sender Fail",
      recipientName: "Client Fail",
      recipientPhone: "+919800000001",
      status: "in_transit",
      destinationGeofence: {
        center: { type: "Point", coordinates: [72.8777, 19.076] },
        radiusMeters: 500,
        enteredAt: null
      },
      createdBy: user._id
    });
    dispatch.shipments.push(shipmentOtpFail._id);
    await dispatch.save();

    await GeofenceEvent.create({
      vehicle: vehicle._id,
      dispatch: dispatch._id,
      shipment: shipmentOtpFail._id,
      eventType: "entered",
      location: { type: "Point", coordinates: [72.8778, 19.0761] },
      distanceMeters: 20,
      occurredAt: new Date()
    });

    const recovered = await evaluateVehicleGeofences({
      vehicle,
      latitude: 19.0761,
      longitude: 72.8778,
      recordedAt: new Date(),
      sendSms: async () => ({ provider: "msg91", delivered: false, errorCode: "SMS_DELIVERY_FAILED" })
    });
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].otpStatus, "send_failed");

    const podWithoutOtpRes = await fetch(`${origin}/api/shipments/${shipmentOtpFail._id}/pod`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipientName: "Client Fail",
        condition: "intact"
      })
    });
    assert.equal(podWithoutOtpRes.status, 409);
    assert.equal((await podWithoutOtpRes.json()).error.code, "OTP_DELIVERY_PENDING");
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
