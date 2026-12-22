import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import OtpQuota from "../models/OtpQuota.js";
import { sendDeliveryOtpSms } from "./sms.js";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;
export const RECIPIENT_OTP_WINDOW_MS = 15 * 60 * 1000;
export const RECIPIENT_OTP_MAX_PER_WINDOW = 5;

function getOtpSecret() {
  return process.env.JWT_SECRET || "cargoloop-dev-otp-secret";
}

function getOtpEncryptionKey() {
  return createHash("sha256").update(getOtpSecret()).digest();
}

/**
 * Encrypts an OTP code with AES-256-GCM for temporary durable outbox storage
 * until SMS dispatch completes.
 */
export function encryptOtpForOutbox(code) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getOtpEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(code), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}.${tag.toString("hex")}.${encrypted.toString("hex")}`;
}

export function decryptOtpFromOutbox(payload) {
  const parts = String(payload || "").split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted outbox OTP payload");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = createDecipheriv("aes-256-gcm", getOtpEncryptionKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
}

export function normalizePhoneKey(phone) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

/**
 * Atomically consumes one OTP quota slot for a recipient phone number in MongoDB
 * so rate limits are shared across backend instances and survive restarts.
 */
export async function consumeRecipientOtpQuota(phone, nowMs = Date.now()) {
  const phoneKey = normalizePhoneKey(phone);
  if (!phoneKey) return { allowed: false, retryAfterSeconds: 0 };

  const now = new Date(nowMs);
  const nextExpiry = new Date(nowMs + RECIPIENT_OTP_WINDOW_MS);

  // 1. Reset expired window or create new window atomically
  const resetOrCreated = await OtpQuota.findOneAndUpdate(
    {
      phoneKey,
      $or: [{ windowExpiresAt: { $lte: now } }]
    },
    { $set: { count: 1, windowExpiresAt: nextExpiry } },
    { returnDocument: "after" }
  );
  if (resetOrCreated) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  // 2. Try inserting if no document exists yet
  try {
    await OtpQuota.create({ phoneKey, count: 1, windowExpiresAt: nextExpiry });
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }

  // 3. Increment existing active window atomically if under limit
  const incremented = await OtpQuota.findOneAndUpdate(
    {
      phoneKey,
      windowExpiresAt: { $gt: now },
      count: { $lt: RECIPIENT_OTP_MAX_PER_WINDOW }
    },
    { $inc: { count: 1 } },
    { returnDocument: "after" }
  );
  if (incremented) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const current = await OtpQuota.findOne({ phoneKey }).select("windowExpiresAt").lean();
  const expiresMs = current?.windowExpiresAt ? new Date(current.windowExpiresAt).valueOf() : nowMs + RECIPIENT_OTP_WINDOW_MS;
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((expiresMs - nowMs) / 1000))
  };
}

export async function resetRecipientOtpQuota() {
  await OtpQuota.deleteMany({});
}

export function hashDeliveryOtp(code) {
  return createHmac("sha256", getOtpSecret()).update(String(code)).digest("hex");
}

export function generateDeliveryOtp() {
  const code = String(randomInt(100000, 1000000));
  return {
    code,
    codeHash: hashDeliveryOtp(code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS)
  };
}

export function verifyDeliveryOtpCode(providedCode, expectedHash) {
  if (!providedCode || !expectedHash) return false;
  const providedHash = hashDeliveryOtp(providedCode);
  const a = Buffer.from(providedHash, "utf8");
  const b = Buffer.from(expectedHash, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Generates and dispatches a fresh 10-minute delivery OTP when recipientPhone is set.
 * Marks deliveryOtp.required = true even if SMS delivery fails so POD cannot silently
 * bypass OTP verification.
 */
export async function issueShipmentOtp(shipment, { sendSms = sendDeliveryOtpSms } = {}) {
  if (!shipment.recipientPhone) {
    return {
      sent: false,
      provider: "none",
      isMock: false,
      errorCode: "MISSING_RECIPIENT_PHONE",
      expiresAt: null
    };
  }

  const quota = await consumeRecipientOtpQuota(shipment.recipientPhone);
  if (!quota.allowed) {
    shipment.deliveryOtp = {
      required: true,
      status: "send_failed",
      codeHash: null,
      expiresAt: null,
      attempts: 0,
      verifiedAt: null,
      sentAt: shipment.deliveryOtp?.sentAt || null,
      lastErrorCode: "OTP_RECIPIENT_RATE_LIMITED"
    };
    return {
      sent: false,
      provider: "rate_limit",
      isMock: false,
      errorCode: "OTP_RECIPIENT_RATE_LIMITED",
      expiresAt: null
    };
  }

  const { code, codeHash, expiresAt } = generateDeliveryOtp();
  const smsResult = await sendSms({
    phone: shipment.recipientPhone,
    trackingNumber: shipment.trackingNumber,
    otp: code
  });

  if (!smsResult.delivered) {
    shipment.deliveryOtp = {
      required: true,
      status: "send_failed",
      codeHash: null,
      expiresAt: null,
      attempts: 0,
      verifiedAt: null,
      sentAt: new Date(),
      lastErrorCode: smsResult.errorCode || "SMS_DELIVERY_FAILED"
    };
    return {
      sent: false,
      provider: smsResult.provider,
      isMock: false,
      errorCode: smsResult.errorCode || "SMS_DELIVERY_FAILED",
      expiresAt: null
    };
  }

  shipment.deliveryOtp = {
    required: true,
    status: "sent",
    codeHash,
    expiresAt,
    attempts: 0,
    verifiedAt: null,
    sentAt: new Date(),
    lastErrorCode: null
  };

  return {
    sent: true,
    provider: smsResult.provider,
    isMock: Boolean(smsResult.isMock),
    expiresAt
  };
}
