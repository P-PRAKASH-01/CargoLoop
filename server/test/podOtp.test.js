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
import OtpQuota from "../src/models/OtpQuota.js";
import ProofOfDelivery from "../src/models/ProofOfDelivery.js";
import Shipment from "../src/models/Shipment.js";
import User from "../src/models/User.js";
import { withAcidTransaction } from "../src/utils/transaction.js";
import {
  consumeRecipientOtpQuota,
  generateDeliveryOtp,
  hashDeliveryOtp,
  OTP_TTL_MS,
  RECIPIENT_OTP_MAX_PER_WINDOW,
  resetRecipientOtpQuota,
  verifyDeliveryOtpCode
} from "../src/utils/otp.js";
import { sendDeliveryOtpSms } from "../src/utils/sms.js";

test("generateDeliveryOtp and verifyDeliveryOtpCode validate 6-digit OTP hashes with 10m TTL", () => {
  const { code, codeHash, expiresAt } = generateDeliveryOtp();
  assert.match(code, /^\d{6}$/);
  assert.equal(OTP_TTL_MS, 10 * 60 * 1000);
  assert.ok(expiresAt.valueOf() > Date.now() && expiresAt.valueOf() <= Date.now() + OTP_TTL_MS + 1000);
  assert.equal(verifyDeliveryOtpCode(code, codeHash), true);
  assert.equal(verifyDeliveryOtpCode("000000", codeHash), false);
});

test("sendDeliveryOtpSms never uses mock fallback in production and handles provider failure", async () => {
  const unconfigured = await sendDeliveryOtpSms(
    { phone: "+919876543210", trackingNumber: "CL-TEST1", otp: "123456" },
    { env: { NODE_ENV: "production" } }
  );
  assert.equal(unconfigured.delivered, false);
  assert.equal(unconfigured.isMock, false);
  assert.equal(unconfigured.errorCode, "SMS_PROVIDER_UNCONFIGURED");

  const failedProvider = await sendDeliveryOtpSms(
    { phone: "+919876543210", trackingNumber: "CL-TEST1", otp: "123456" },
    {
      env: { NODE_ENV: "production", MSG91_AUTH_KEY: "key", MSG91_TEMPLATE_ID: "tpl" },
      fetchImpl: async () => ({ ok: false, status: 502 })
    }
  );
  assert.equal(failedProvider.delivered, false);
  assert.equal(failedProvider.errorCode, "SMS_DELIVERY_FAILED");
});

test("POD photo upload, OTP enforcement, attempt lockout, and delivery completion", async () => {
  process.env.JWT_SECRET = "test-jwt-secret-that-is-at-least-32-bytes-long";
  const tempUploadDir = path.join(os.tmpdir(), `cargoloop-pod-test-${Date.now()}`);
  process.env.POD_UPLOAD_DIR = tempUploadDir;

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await OtpQuota.init();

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

    // 1. Rejects non-image photo upload and spoofed MIME magic bytes
    const badPhotoRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain"
      },
      body: "not-an-image"
    });
    assert.equal(badPhotoRes.status, 400);

    const spoofedPhotoRes = await fetch(`${origin}/api/shipments/${shipment._id}/pod/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/jpeg"
      },
      body: Buffer.from("<script>alert(1)</script>")
    });
    assert.equal(spoofedPhotoRes.status, 400);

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
    assert.equal(savedPod.recordedByRole, "agent");

    // 5b. Unauthenticated photo retrieval is rejected; authenticated retrieval succeeds
    const unauthPhotoGet = await fetch(`${origin}/api/shipments/${shipment._id}/pod/photo`);
    assert.equal(unauthPhotoGet.status, 401);
    const authPhotoGet = await fetch(`${origin}/api/shipments/${shipment._id}/pod/photo`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(authPhotoGet.status, 200);
    assert.equal(authPhotoGet.headers.get("content-type"), "image/jpeg");

    // 6. Atomic cooldown on concurrent OTP send requests
    const shipment2 = await Shipment.create({
      origin: "Delhi",
      destination: "Jaipur",
      senderName: "Sender Two",
      recipientName: "Client Two",
      recipientPhone: "+919999888877",
      status: "in_transit",
      createdBy: agent._id
    });
    const [sendA, sendB] = await Promise.all([
      fetch(`${origin}/api/shipments/${shipment2._id}/otp/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      }),
      fetch(`${origin}/api/shipments/${shipment2._id}/otp/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      })
    ]);
    const statuses = [sendA.status, sendB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 429]);

    // 7. MongoDB-backed recipient OTP quota enforces limit across calls
    await resetRecipientOtpQuota();
    for (let i = 0; i < RECIPIENT_OTP_MAX_PER_WINDOW; i += 1) {
      assert.equal((await consumeRecipientOtpQuota("+919876543210")).allowed, true);
    }
    assert.equal((await consumeRecipientOtpQuota("+919876543210")).allowed, false);

    // 8. Production requires MongoDB replica set for ACID transactions
    await assert.rejects(
      () => withAcidTransaction(async () => "ok", { env: { NODE_ENV: "production" } }),
      { status: 500, code: "DATABASE_TRANSACTIONS_REQUIRED" }
    );
  } finally {
    await resetRecipientOtpQuota();
    delete process.env.POD_UPLOAD_DIR;
    await rm(tempUploadDir, { recursive: true, force: true });
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await mongoose.disconnect();
    await mongod.stop();
  }
});
