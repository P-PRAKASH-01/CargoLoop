import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sendDeliveryOtpSms } from "./sms.js";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;

function getOtpSecret() {
  return process.env.JWT_SECRET || "cargoloop-dev-otp-secret";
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

export function getOtpCooldownRemainingSeconds(shipment, nowMs = Date.now()) {
  const sentAt = shipment?.deliveryOtp?.sentAt ? new Date(shipment.deliveryOtp.sentAt).valueOf() : 0;
  if (!sentAt) return 0;
  const remainingMs = sentAt + OTP_RESEND_COOLDOWN_MS - nowMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

/**
 * Generates and dispatches a fresh 10-minute delivery OTP when recipientPhone is set.
 * Only replaces shipment.deliveryOtp if the SMS provider accepted the message.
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

  const { code, codeHash, expiresAt } = generateDeliveryOtp();
  const smsResult = await sendSms({
    phone: shipment.recipientPhone,
    trackingNumber: shipment.trackingNumber,
    otp: code
  });

  if (!smsResult.delivered) {
    return {
      sent: false,
      provider: smsResult.provider,
      isMock: false,
      errorCode: smsResult.errorCode || "SMS_DELIVERY_FAILED",
      expiresAt: null
    };
  }

  shipment.deliveryOtp = {
    codeHash,
    expiresAt,
    attempts: 0,
    verifiedAt: null,
    sentAt: new Date()
  };

  return {
    sent: true,
    provider: smsResult.provider,
    isMock: Boolean(smsResult.isMock),
    expiresAt
  };
}
