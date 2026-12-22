import { timingSafeEqual } from "node:crypto";
import { httpError } from "../utils/httpError.js";

function secretsMatch(provided, expected) {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Verifies the shared X-Traccar-Secret header on incoming Traccar webhooks.
 * In non-production environments without a configured secret, requests are allowed
 * so local device simulators can be tested without extra setup.
 */
export function verifyTraccarSecret(req, res, next) {
  const expected = (process.env.TRACCAR_WEBHOOK_SECRET || "").trim();
  const isProduction = process.env.NODE_ENV === "production";

  if (!expected) {
    if (isProduction) {
      return next(httpError(500, "SERVER_CONFIGURATION_ERROR", "TRACCAR_WEBHOOK_SECRET is not configured"));
    }
    return next();
  }

  const provided = req.get("x-traccar-secret") || "";
  if (!provided || !secretsMatch(provided, expected)) {
    return next(httpError(401, "INVALID_WEBHOOK_SECRET", "Invalid or missing Traccar webhook secret"));
  }

  return next();
}
