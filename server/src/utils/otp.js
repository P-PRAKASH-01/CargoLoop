import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sendDeliveryOtpSms } from "./sms.js";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;
export const RECIPIENT_OTP_WINDOW_MS = 15 * 60 * 1000;
export const RECIPIENT_OTP_MAX_PER_WINDOW = 5;

const recipientWindowMap = new Map();

function getOtpSecret() {
  return process.env.JWT_SECRET || "cargoloop-dev-otp-secret";
}

function normalizePhoneKey(phone) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

export function consumeRecipientOtpQuota(phone, nowMs = Date.now()) {
  const key = normalizePhoneKey(phone);
  if (!key) return { allowed: false, retryAfterSeconds: 0 };

  const cutoff = nowMs - RECIPIENT_OTP_WINDOW_MS;
  const recent = (recipientWindowMap.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= RECIPIENT_OTP_MAX_PER_WINDOW) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + RECIPIENT_OTP_WINDOW_MS - nowMs) / 1000));
    recipientWindowMap.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(nowMs);
  recipientWindowMap.set(key, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetRecipientOtpQuota() {
  recipientWindowMap.clear();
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

  const quota = consumeRecipientOtpQuota(shipment.recipientPhone);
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
