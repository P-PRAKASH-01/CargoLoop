import { log, logError } from "./logger.js";

const SMS_TIMEOUT_MS = 5000;

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\s+/g, "");
  if (digits.length <= 4) return "****";
  return `${"*".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

/**
 * Sends a delivery OTP SMS via MSG91.
 * In production, missing credentials fail closed and never fall back to mock delivery.
 */
export async function sendDeliveryOtpSms(
  { phone, trackingNumber, otp },
  { fetchImpl = globalThis.fetch, env = process.env } = {}
) {
  const cleanPhone = String(phone || "").trim();
  if (!cleanPhone) {
    return { provider: "none", delivered: false, isMock: false, errorCode: "MISSING_RECIPIENT_PHONE" };
  }

  const authKey = (env.MSG91_AUTH_KEY || "").trim();
  const templateId = (env.MSG91_TEMPLATE_ID || "").trim();
  const isProduction = env.NODE_ENV === "production";

  if (!authKey || !templateId) {
    if (isProduction) {
      logError("sms.provider_unconfigured", new Error("MSG91 credentials are missing in production"), {
        trackingNumber
      });
      return {
        provider: "msg91",
        delivered: false,
        isMock: false,
        errorCode: "SMS_PROVIDER_UNCONFIGURED"
      };
    }

    log("info", "sms.mock_sent", {
      trackingNumber,
      phone: maskPhone(cleanPhone),
      mode: "development_mock"
    });
    return { provider: "mock", delivered: true, isMock: true };
  }

  const normalizedMobile = cleanPhone.replace(/[^\d]/g, "");
  try {
    const response = await fetchImpl("https://control.msg91.com/api/v5/flow/", {
      method: "POST",
      headers: {
        authkey: authKey,
        "content-type": "application/json"
      },
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
      body: JSON.stringify({
        template_id: templateId,
        sender: (env.MSG91_SENDER_ID || "CARGOL").trim(),
        recipients: [
          {
            mobiles: normalizedMobile,
            var1: trackingNumber,
            var2: otp
          }
        ]
      })
    });
    if (!response.ok) {
      logError("sms.msg91_failed", new Error(`MSG91 returned HTTP ${response.status}`), { trackingNumber });
      return { provider: "msg91", delivered: false, isMock: false, errorCode: "SMS_DELIVERY_FAILED" };
    }
    log("info", "sms.msg91_sent", { trackingNumber, phone: maskPhone(cleanPhone) });
    return { provider: "msg91", delivered: true, isMock: false };
  } catch (error) {
    logError("sms.msg91_error", error, { trackingNumber });
    return { provider: "msg91", delivered: false, isMock: false, errorCode: "SMS_DELIVERY_FAILED" };
  }
}
