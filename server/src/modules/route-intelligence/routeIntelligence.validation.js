import { httpError } from "../../utils/httpError.js";
import { assertAllowedFields, requireObject, validateObjectIdField } from "../../utils/validation.js";
import { isValidGeoJsonLineString } from "./utils/polyline.js";

const VALID_VEHICLE_TYPES = new Set(["van", "box_truck", "semi_trailer", "reefer"]);
const TOP_LEVEL_FIELDS = new Set(["origin", "destination", "vehicleProfile", "includeAlternatives"]);
const COORD_FIELDS = new Set(["latitude", "longitude"]);
const PROFILE_FIELDS = new Set(["vehicleId", "type"]);

function parseCoordinatePair(value, label) {
  requireObject(value);
  assertAllowedFields(value, COORD_FIELDS);

  const { latitude, longitude } = value;

  if (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw httpError(400, "INVALID_INPUT", `${label}.latitude must be a finite number between -90 and 90`);
  }
  if (typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw httpError(400, "INVALID_INPUT", `${label}.longitude must be a finite number between -180 and 180`);
  }

  return { latitude, longitude };
}

function parseVehicleProfile(rawProfile) {
  requireObject(rawProfile);
  assertAllowedFields(rawProfile, PROFILE_FIELDS);

  const profile = {};
  if (rawProfile.vehicleId !== undefined && rawProfile.vehicleId !== null && rawProfile.vehicleId !== "") {
    profile.vehicleId = validateObjectIdField(rawProfile.vehicleId, "vehicleProfile.vehicleId");
  }
  if (rawProfile.type !== undefined) {
    if (typeof rawProfile.type !== "string" || !VALID_VEHICLE_TYPES.has(rawProfile.type)) {
      throw httpError(400, "INVALID_INPUT", "vehicleProfile.type is invalid");
    }
    profile.type = rawProfile.type;
  }

  return profile;
}

/**
 * Validates and normalizes the POST /api/route-intelligence/preview request body.
 */
export function parseRoutePreviewInput(body) {
  requireObject(body);
  assertAllowedFields(body, TOP_LEVEL_FIELDS);

  const origin = parseCoordinatePair(body.origin, "origin");
  const destination = parseCoordinatePair(body.destination, "destination");

  if (origin.latitude === destination.latitude && origin.longitude === destination.longitude) {
    throw httpError(400, "INVALID_INPUT", "origin and destination coordinates must be distinct");
  }

  let vehicleProfile = null;
  if (body.vehicleProfile !== undefined && body.vehicleProfile !== null) {
    vehicleProfile = parseVehicleProfile(body.vehicleProfile);
  }

  let includeAlternatives = true;
  if (body.includeAlternatives !== undefined) {
    if (typeof body.includeAlternatives !== "boolean") {
      throw httpError(400, "INVALID_INPUT", "includeAlternatives must be a boolean");
    }
    includeAlternatives = body.includeAlternatives;
  }

  return {
    origin,
    destination,
    vehicleProfile,
    includeAlternatives
  };
}

const EVALUATE_FIELDS = new Set(["geometry", "vehicleLocation", "accuracyMeters", "thresholdMeters"]);

/**
 * Validates the POST /api/route-intelligence/evaluate request body.
 */
export function parseRouteEvaluateInput(body) {
  requireObject(body);
  assertAllowedFields(body, EVALUATE_FIELDS);

  if (!isValidGeoJsonLineString(body.geometry)) {
    throw httpError(400, "INVALID_INPUT", "geometry must be a valid GeoJSON LineString with [longitude, latitude] points");
  }

  const vehicleLocation = parseCoordinatePair(body.vehicleLocation, "vehicleLocation");

  let accuracyMeters = null;
  if (body.accuracyMeters !== undefined && body.accuracyMeters !== null) {
    if (typeof body.accuracyMeters !== "number" || !Number.isFinite(body.accuracyMeters) || body.accuracyMeters < 0 || body.accuracyMeters > 50000) {
      throw httpError(400, "INVALID_INPUT", "accuracyMeters must be a finite number between 0 and 50000");
    }
    accuracyMeters = body.accuracyMeters;
  }

  let thresholdMeters;
  if (body.thresholdMeters !== undefined) {
    if (typeof body.thresholdMeters !== "number" || !Number.isFinite(body.thresholdMeters) || body.thresholdMeters < 50 || body.thresholdMeters > 50000) {
      throw httpError(400, "INVALID_INPUT", "thresholdMeters must be a finite number between 50 and 50000");
    }
    thresholdMeters = body.thresholdMeters;
  }

  return {
    geometry: body.geometry,
    vehicleLocation,
    accuracyMeters,
    ...(thresholdMeters !== undefined ? { thresholdMeters } : {})
  };
}
