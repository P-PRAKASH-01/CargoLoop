import { httpError } from "../../utils/httpError.js";
import { assertAllowedFields, requireObject, validateObjectIdField } from "../../utils/validation.js";

const VALID_VEHICLE_TYPES = new Set(["van", "box_truck", "semi_trailer", "reefer"]);
const TOP_LEVEL_FIELDS = new Set(["origin", "destination", "vehicleProfile", "includeAlternatives"]);
const COORD_FIELDS = new Set(["latitude", "longitude"]);
const PROFILE_FIELDS = new Set(["vehicleId", "type", "verifiedSpecs"]);
const SPEC_FIELDS = new Set([
  "heightMeters",
  "widthMeters",
  "lengthMeters",
  "grossWeightTons",
  "axleLoadTons",
  "axleCount"
]);

function parseCoordinatePair(value, label) {
  requireObject(value);
  assertAllowedFields(value, COORD_FIELDS);

  const latitude = Number(value.latitude);
  const longitude = Number(value.longitude);

  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw httpError(400, "INVALID_INPUT", `${label}.latitude must be a finite number between -90 and 90`);
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw httpError(400, "INVALID_INPUT", `${label}.longitude must be a finite number between -180 and 180`);
  }

  return { latitude, longitude };
}

function parsePositiveNumber(value, field, { min, max }) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw httpError(400, "INVALID_INPUT", `${field} must be between ${min} and ${max}`);
  }
  return num;
}

function parseVerifiedSpecs(rawSpecs) {
  requireObject(rawSpecs);
  assertAllowedFields(rawSpecs, SPEC_FIELDS);

  const specs = {
    heightMeters: parsePositiveNumber(rawSpecs.heightMeters, "verifiedSpecs.heightMeters", { min: 0.5, max: 6 }),
    widthMeters: parsePositiveNumber(rawSpecs.widthMeters, "verifiedSpecs.widthMeters", { min: 0.5, max: 5 }),
    lengthMeters: parsePositiveNumber(rawSpecs.lengthMeters, "verifiedSpecs.lengthMeters", { min: 1, max: 35 }),
    grossWeightTons: parsePositiveNumber(rawSpecs.grossWeightTons, "verifiedSpecs.grossWeightTons", { min: 0.1, max: 120 })
  };

  if (rawSpecs.axleLoadTons !== undefined) {
    specs.axleLoadTons = parsePositiveNumber(rawSpecs.axleLoadTons, "verifiedSpecs.axleLoadTons", { min: 0.1, max: 30 });
  }
  if (rawSpecs.axleCount !== undefined) {
    const count = Number(rawSpecs.axleCount);
    if (!Number.isInteger(count) || count < 2 || count > 12) {
      throw httpError(400, "INVALID_INPUT", "verifiedSpecs.axleCount must be an integer between 2 and 12");
    }
    specs.axleCount = count;
  }

  return specs;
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
  if (rawProfile.verifiedSpecs !== undefined && rawProfile.verifiedSpecs !== null) {
    profile.verifiedSpecs = parseVerifiedSpecs(rawProfile.verifiedSpecs);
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
