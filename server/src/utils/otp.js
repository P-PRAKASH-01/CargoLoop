import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sendDeliveryOtpSms } from "./sms.js";

const OTP_TTL_MS = 24 * 60 * 60 * 1000;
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

/**
 * Generates and attaches a fresh delivery OTP to a shipment and dispatches
 * it via SMS when recipientPhone is available.
 */
export async function issueShipmentOtp(shipment) {
  if (!shipment.recipientPhone) {
    return {
      sent: false,
      provider: "none",
      expiresAt: null
    };
  }

  const { code, codeHash, expiresAt } = generateDeliveryOtp();
  const sentAt = new Date();
  shipment.deliveryOtp = {
    codeHash,
    expiresAt,
    attempts: 0,
    verifiedAt: null,
    sentAt
  };

  const smsResult = await sendDeliveryOtpSms({
    phone: shipment.recipientPhone,
    trackingNumber: shipment.trackingNumber,
    otp: code
  });

  return {
    sent: smsResult.delivered,
    provider: smsResult.provider,
    expiresAt
  };
}
