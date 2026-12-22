import { httpError } from "../utils/httpError.js";
import { requireObject } from "../utils/validation.js";

const KNOTS_TO_KMH = 1.852;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

/**
 * Normalizes both Traccar's native JSON forwarder format ({ position, device })
 * and flat simulator payloads ({ uniqueId, latitude, longitude, ... }).
 */
export function parseTraccarPayload(body) {
  requireObject(body);

  const hasNestedPosition = body.position !== undefined;
  const position = hasNestedPosition ? body.position : body;
  const device = body.device && typeof body.device === "object" ? body.device : body;

  if (!position || typeof position !== "object" || Array.isArray(position)) {
    throw httpError(400, "INVALID_INPUT", "Invalid Traccar position payload");
  }

  const rawDeviceId = device.uniqueId ?? body.uniqueId ?? body.deviceId;
  const gpsDeviceId = typeof rawDeviceId === "string" || typeof rawDeviceId === "number"
    ? String(rawDeviceId).trim()
    : "";
  if (!gpsDeviceId || gpsDeviceId.length > 64) {
    throw httpError(400, "INVALID_INPUT", "device uniqueId must be 1–64 characters");
  }

  const lat = Number(position.latitude ?? position.lat);
  const lng = Number(position.longitude ?? position.lng ?? position.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw httpError(400, "INVALID_INPUT", "latitude must be between -90 and 90");
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw httpError(400, "INVALID_INPUT", "longitude must be between -180 and 180");
  }

  let speedKmh = 0;
  if (position.speedKmh !== undefined) {
    const parsed = Number(position.speedKmh);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw httpError(400, "INVALID_INPUT", "speedKmh must be a non-negative number");
    }
    speedKmh = Math.round(parsed * 100) / 100;
  } else if (position.speed !== undefined) {
    const knots = Number(position.speed);
    if (!Number.isFinite(knots) || knots < 0) {
      throw httpError(400, "INVALID_INPUT", "speed must be a non-negative number");
    }
    speedKmh = Math.round(knots * KNOTS_TO_KMH * 100) / 100;
  }

  let heading;
  const rawHeading = position.course ?? position.heading;
  if (rawHeading !== undefined && rawHeading !== null) {
    const parsedHeading = Number(rawHeading);
    if (!Number.isFinite(parsedHeading) || parsedHeading < 0 || parsedHeading > 360) {
      throw httpError(400, "INVALID_INPUT", "heading/course must be between 0 and 360");
    }
    heading = parsedHeading;
  }

  const rawIgnition = position.attributes?.ignition ?? position.ignition;
  const ignition = typeof rawIgnition === "boolean" ? rawIgnition : undefined;

  let accuracyMeters;
  const rawAccuracy = position.accuracy ?? position.accuracyMeters;
  if (rawAccuracy !== undefined && rawAccuracy !== null) {
    const parsedAccuracy = Number(rawAccuracy);
    if (!Number.isFinite(parsedAccuracy) || parsedAccuracy < 0) {
      throw httpError(400, "INVALID_INPUT", "accuracy must be a non-negative number");
    }
    accuracyMeters = parsedAccuracy;
  }

  const rawTimestamp = position.fixTime ?? position.deviceTime ?? position.recordedAt;
  const recordedAt = rawTimestamp ? new Date(rawTimestamp) : new Date();
  if (Number.isNaN(recordedAt.getTime())) {
    throw httpError(400, "INVALID_INPUT", "Invalid telemetry timestamp");
  }
  if (recordedAt.getTime() > Date.now() + MAX_FUTURE_SKEW_MS) {
    throw httpError(400, "INVALID_INPUT", "Telemetry timestamp cannot be in the future");
  }

  return {
    gpsDeviceId,
    latitude: lat,
    longitude: lng,
    speedKmh,
    heading,
    ignition,
    accuracyMeters,
    recordedAt
  };
}
