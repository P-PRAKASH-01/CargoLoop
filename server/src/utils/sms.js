import { log, logError } from "./logger.js";

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\s+/g, "");
  if (digits.length <= 4) return "****";
  return `${"*".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

/**
 * Sends a delivery OTP SMS via MSG91 when configured, or logs a mock SMS
 * in local/test environments.
 */
export async function sendDeliveryOtpSms({ phone, trackingNumber, otp }) {
  const cleanPhone = String(phone || "").trim();
  if (!cleanPhone) {
    return { provider: "none", delivered: false };
  }

  const authKey = (process.env.MSG91_AUTH_KEY || "").trim();
  const templateId = (process.env.MSG91_TEMPLATE_ID || "").trim();

  if (!authKey || !templateId) {
    log("info", "sms.mock_sent", {
      trackingNumber,
      phone: maskPhone(cleanPhone)
    });
    return { provider: "mock", delivered: true };
  }

  const normalizedMobile = cleanPhone.replace(/[^\d]/g, "");
  try {
    const response = await fetch("https://control.msg91.com/api/v5/flow/", {
      method: "POST",
      headers: {
        authkey: authKey,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        template_id: templateId,
        sender: (process.env.MSG91_SENDER_ID || "CARGOL").trim(),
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
      return { provider: "msg91", delivered: false };
    }
    log("info", "sms.msg91_sent", { trackingNumber, phone: maskPhone(cleanPhone) });
    return { provider: "msg91", delivered: true };
  } catch (error) {
    logError("sms.msg91_error", error, { trackingNumber });
    return { provider: "msg91", delivered: false };
  }
}
