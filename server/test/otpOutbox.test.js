import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import OtpOutboxJob from "../src/models/OtpOutboxJob.js";
import OtpQuota from "../src/models/OtpQuota.js";
import Shipment from "../src/models/Shipment.js";
import User from "../src/models/User.js";
import {
  encryptOtpForOutbox,
  hashDeliveryOtp,
  resetRecipientOtpQuota
} from "../src/utils/otp.js";
import { enqueueGeofenceOtpJob, processPendingOtpJobs } from "../src/utils/otpOutboxWorker.js";

test("Durable OTP outbox worker recovers crash-before-SMS, crash-after-SMS, and retry exhaustion", async () => {
  process.env.JWT_SECRET = "test-jwt-secret-that-is-at-least-32-bytes-long";

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([OtpOutboxJob.init(), OtpQuota.init()]);

  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
    const agent = await User.create({
      name: "Outbox Agent",
      email: "outbox-agent@example.com",
      passwordHash: "hash-placeholder",
      role: "agent",
      sessionVersion: 1
    });
    const token = createAccessToken(agent._id, agent.sessionVersion);

    // Scenario 1: Crash after DB persist, before SMS dispatch
    const shipment1 = await Shipment.create({
      origin: "Pune",
      destination: "Mumbai",
      senderName: "Sender A",
      recipientName: "Client A",
      recipientPhone: "+919811111111",
      status: "out_for_delivery",
      deliveryOtp: {
        required: true,
        status: "pending_send",
        codeHash: hashDeliveryOtp("654321"),
        expiresAt: new Date(Date.now() + 600_000),
        attempts: 0
      },
      createdBy: agent._id
    });

    await enqueueGeofenceOtpJob({
      shipment: shipment1,
      otpCode: "654321",
      idempotencyKey: `geofence:${shipment1._id}`
    });
    // Idempotent enqueue must not create duplicate job
    await enqueueGeofenceOtpJob({
      shipment: shipment1,
      otpCode: "654321",
      idempotencyKey: `geofence:${shipment1._id}`
    });
    assert.equal(await OtpOutboxJob.countDocuments({ shipment: shipment1._id }), 1);

    const dispatched = [];
    const count1 = await processPendingOtpJobs({
      sendSms: async (msg) => {
        dispatched.push(msg);
        return { provider: "msg91", delivered: true };
      }
    });
    assert.equal(count1, 1);
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].otp, "654321");

    const updatedS1 = await Shipment.findById(shipment1._id).lean();
    assert.equal(updatedS1.deliveryOtp.status, "sent");
    const job1 = await OtpOutboxJob.findOne({ shipment: shipment1._id }).lean();
    assert.equal(job1.status, "sent");
    assert.equal(job1.otpEncrypted, null);

    // Scenario 2A: Crash after SMS reached recipient, before status update to "sent"
    // Driver submits recipient's valid OTP while shipment.deliveryOtp.status is still "pending_send"
    const shipment2 = await Shipment.create({
      origin: "Pune",
      destination: "Mumbai",
      senderName: "Sender B",
      recipientName: "Client B",
      recipientPhone: "+919822222222",
      status: "out_for_delivery",
      deliveryOtp: {
        required: true,
        status: "pending_send",
        codeHash: hashDeliveryOtp("778899"),
        expiresAt: new Date(Date.now() + 600_000),
        attempts: 0
      },
      createdBy: agent._id
    });

    const podRes = await fetch(`${origin}/api/shipments/${shipment2._id}/pod`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipientName: "Client B",
        condition: "intact",
        otp: "778899"
      })
    });
    assert.equal(podRes.status, 201);
    assert.equal((await podRes.json()).data.shipment.deliveryOtp.status, "verified");

    // Scenario 2B: Expired lease on "processing" job is reclaimed by worker
    const shipment3 = await Shipment.create({
      origin: "Delhi",
      destination: "Jaipur",
      senderName: "Sender C",
      recipientName: "Client C",
      recipientPhone: "+919833333333",
      status: "out_for_delivery",
      deliveryOtp: {
        required: true,
        status: "pending_send",
        codeHash: hashDeliveryOtp("112233"),
        expiresAt: new Date(Date.now() + 600_000),
        attempts: 0
      },
      createdBy: agent._id
    });
    await OtpOutboxJob.create({
      shipment: shipment3._id,
      trackingNumber: shipment3.trackingNumber,
      recipientPhone: shipment3.recipientPhone,
      idempotencyKey: `geofence:${shipment3._id}`,
      otpEncrypted: encryptOtpForOutbox("112233"),
      status: "processing",
      attempts: 1,
      maxAttempts: 5,
      lockedUntil: new Date(Date.now() - 5_000),
      nextRetryAt: new Date(Date.now() - 5_000)
    });

    const reclaimed = await processPendingOtpJobs({
      sendSms: async () => ({ provider: "msg91", delivered: true })
    });
    assert.equal(reclaimed, 1);
    assert.equal((await Shipment.findById(shipment3._id).lean()).deliveryOtp.status, "sent");

    // Scenario 3: Retry exhaustion marks job failed and shipment send_failed (blocking POD)
    const shipment4 = await Shipment.create({
      origin: "Delhi",
      destination: "Agra",
      senderName: "Sender D",
      recipientName: "Client D",
      recipientPhone: "+919844444444",
      status: "out_for_delivery",
      deliveryOtp: {
        required: true,
        status: "pending_send",
        codeHash: hashDeliveryOtp("445566"),
        expiresAt: new Date(Date.now() + 600_000),
        attempts: 0
      },
      createdBy: agent._id
    });
    await OtpOutboxJob.create({
      shipment: shipment4._id,
      trackingNumber: shipment4.trackingNumber,
      recipientPhone: shipment4.recipientPhone,
      idempotencyKey: `geofence:${shipment4._id}`,
      otpEncrypted: encryptOtpForOutbox("445566"),
      status: "pending",
      attempts: 4,
      maxAttempts: 5,
      nextRetryAt: new Date(Date.now() - 1_000)
    });

    await processPendingOtpJobs({
      sendSms: async () => ({ provider: "msg91", delivered: false, errorCode: "SMS_DELIVERY_FAILED" })
    });

    const failedJob = await OtpOutboxJob.findOne({ shipment: shipment4._id }).lean();
    assert.equal(failedJob.status, "failed");
    assert.equal(failedJob.otpEncrypted, null);
    assert.equal((await Shipment.findById(shipment4._id).lean()).deliveryOtp.status, "send_failed");

    const blockedPodRes = await fetch(`${origin}/api/shipments/${shipment4._id}/pod`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipientName: "Client D",
        condition: "intact",
        otp: "445566"
      })
    });
    assert.equal(blockedPodRes.status, 409);
    assert.equal((await blockedPodRes.json()).error.code, "OTP_DELIVERY_PENDING");
  } finally {
    await resetRecipientOtpQuota();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await mongoose.disconnect();
    await mongod.stop();
  }
});
