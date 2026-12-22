import { httpError } from "../utils/httpError.js";
import { assertAllowedFields, parseIsoDate, requireObject } from "../utils/validation.js";

export const podConditions = new Set(["intact", "damaged", "partial"]);

export function parsePodInput(body) {
  requireObject(body);
  assertAllowedFields(
    body,
    new Set(["recipientName", "condition", "deliveryLocation", "signatureRef", "photoUrl", "otp", "notes", "deliveredAt"])
  );

  const recipientName = typeof body.recipientName === "string" ? body.recipientName.trim() : "";
  if (!recipientName || recipientName.length > 100) {
    throw httpError(400, "INVALID_INPUT", "recipientName must be 1–100 characters");
  }

  if (!podConditions.has(body.condition)) {
    throw httpError(400, "INVALID_INPUT", "condition must be intact, damaged, or partial");
  }

  let deliveryLocation = "";
  if (body.deliveryLocation !== undefined) {
    deliveryLocation = typeof body.deliveryLocation === "string" ? body.deliveryLocation.trim() : "";
    if (deliveryLocation.length > 120) {
      throw httpError(400, "INVALID_INPUT", "deliveryLocation must be no more than 120 characters");
    }
  }

  let signatureRef = "";
  if (body.signatureRef !== undefined) {
    signatureRef = typeof body.signatureRef === "string" ? body.signatureRef.trim() : "";
    if (signatureRef.length > 120) {
      throw httpError(400, "INVALID_INPUT", "signatureRef must be no more than 120 characters");
    }
  }

  let photoUrl = "";
  if (body.photoUrl !== undefined && body.photoUrl !== null && body.photoUrl !== "") {
    photoUrl = typeof body.photoUrl === "string" ? body.photoUrl.trim() : "";
    if (photoUrl.length > 500 || (!photoUrl.startsWith("/uploads/pod/") && !photoUrl.startsWith("https://"))) {
      throw httpError(400, "INVALID_INPUT", "photoUrl must be a valid POD upload path or HTTPS URL");
    }
  }

  let otp = "";
  if (body.otp !== undefined && body.otp !== null && body.otp !== "") {
    otp = typeof body.otp === "string" || typeof body.otp === "number" ? String(body.otp).trim() : "";
    if (!/^\d{6}$/.test(otp)) {
      throw httpError(400, "INVALID_INPUT", "otp must be a 6-digit numeric code");
    }
  }

  let notes = "";
  if (body.notes !== undefined) {
    notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes.length > 1000) {
      throw httpError(400, "INVALID_INPUT", "notes must be no more than 1000 characters");
    }
  }

  const deliveredAt = body.deliveredAt === undefined ? new Date() : parseIsoDate(body.deliveredAt, "deliveredAt");
  if (deliveredAt.valueOf() > Date.now() + 60_000) {
    throw httpError(400, "INVALID_INPUT", "deliveredAt must be no later than now");
  }

  return { recipientName, condition: body.condition, deliveryLocation, signatureRef, photoUrl, otp, notes, deliveredAt };
}
