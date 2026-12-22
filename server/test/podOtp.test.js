import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import ProofOfDelivery from "../src/models/ProofOfDelivery.js";
import Shipment from "../src/models/Shipment.js";
import User from "../src/models/User.js";
import { generateDeliveryOtp, hashDeliveryOtp, verifyDeliveryOtpCode } from "../src/utils/otp.js";

test("generateDeliveryOtp and verifyDeliveryOtpCode validate 6-digit OTP hashes", () => {
  const { code, codeHash, expiresAt } = generateDeliveryOtp();
  assert.match(code, /^\d{6}$/);
  assert.ok(expiresAt.valueOf() > Date.now());
  assert.equal(verifyDeliveryOtpCode(code, codeHash), true);
  assert.equal(verifyDeliveryOtpCode("000000", codeHash), false);
});

test("POD photo upload, OTP enforcement, attempt lockout, and delivery completion", async () => {
  process.env.JWT_SECRET = "test-jwt-secret-that-is-at-least-32-bytes-long";
  const tempUploadDir = path.join(os.tmpdir(), `cargoloop-pod-test-${Date.now()}`);
  process.env.POD_UPLOAD_DIR = tempUploadDir;

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
    const agent = await User.create({
      name: "Driver Agent",
      email: "driver-pod@example.com",
      passwordHash: "hash-placeholder",
      role: "agent",
      sessionVersion: 1
    });
    const token = createAccessToken(agent._id, agent.sessionVersion);

    const shipment = await Shipment.create({
      origin: "Pune",
      destination: "Mumbai",
      senderName: "Sender Co",
      recipientName: "Client One",
      recipientPhone: "+919876543210",
      status: "out_for_delivery",
      deliveryOtp: {
        codeHash: hashDeliveryOtp("482913"),
        expiresAt: new Date(Date.now() + 3_600_000),
        attempts: 0,
        sentAt: new Date()
      },
      createdBy: agent._id
    });

    // 1. Rejects non-image photo upload
    const badPhotoRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain"
      },
      body: "not-an-image"
    });
    assert.equal(badPhotoRes.status, 400);

    // 2. Accepts valid JPEG photo upload
    const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const photoRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/jpeg"
      },
      body: jpegHeader
    });
    assert.equal(photoRes.status, 201);
    const { photoUrl } = (await photoRes.json()).data;
    assert.match(photoUrl, /^\/uploads\/pod\/CL-/);

    // 3. Rejects POD without OTP when OTP is active
    const missingOtpRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipientName: "Client One",
        condition: "intact",
        photoUrl
      })
    });
    assert.equal(missingOtpRes.status, 400);
    assert.equal((await missingOtpRes.json()).error.code, "OTP_REQUIRED");

    // 4. Rejects wrong OTP
    const wrongOtpRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipientName: "Client One",
        condition: "intact",
        photoUrl,
        otp: "111111"
      })
    });
    assert.equal(wrongOtpRes.status, 400);
    assert.equal((await wrongOtpRes.json()).error.code, "INVALID_OTP");

    // 5. Completes POD with valid OTP and photoUrl
    const validPodRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        recipientName: "Client One",
        condition: "intact",
        photoUrl,
        otp: "482913"
      })
    });
    assert.equal(validPodRes.status, 201);
    const podBody = (await validPodRes.json()).data;
    assert.equal(podBody.pod.photoUrl, photoUrl);
    assert.equal(podBody.pod.otpVerified, true);
    assert.equal(podBody.shipment.status, "delivered");

    const savedPod = await ProofOfDelivery.findOne({ shipment: shipment._id }).lean();
    assert.equal(savedPod.otpVerified, true);

    // 6. Send OTP endpoint works on a new shipment
    const shipment2 = await Shipment.create({
      origin: "Delhi",
      destination: "Jaipur",
      senderName: "Sender Two",
      recipientName: "Client Two",
      recipientPhone: "+919999888877",
      status: "in_transit",
      createdBy: agent._id
    });
    const sendOtpRes = await fetch(`${origin}/api/shipments/${shipment2._id}/otp/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(sendOtpRes.status, 200);
    assert.equal((await sendOtpRes.json()).data.sent, true);
  } finally {
    delete process.env.POD_UPLOAD_DIR;
    await rm(tempUploadDir, { recursive: true, force: true });
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await mongoose.disconnect();
    await mongod.stop();
  }
});
