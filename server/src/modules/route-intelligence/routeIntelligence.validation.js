import { httpError } from "../../utils/httpError.js";
import { assertAllowedFields, requireObject, validateObjectIdField } from "../../utils/validation.js";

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
