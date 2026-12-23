import Vehicle from "../../models/Vehicle.js";
import { httpError } from "../../utils/httpError.js";
import { createRoutingProviderFromEnv } from "./providers/routingProvider.js";
import { evaluateRouteDeviation } from "./utils/deviation.js";

async function defaultFindVehicleById(vehicleId) {
  return Vehicle.findById(vehicleId).select("_id type").lean();
}

/**
 * Generates a normalized route preview using the configured routing provider.
 * Vehicle lookups resolve only vehicle type without equating payload capacity with gross weight.
 */
export async function previewRoute(
  input,
  {
    provider = createRoutingProviderFromEnv(),
    findVehicleById = defaultFindVehicleById
  } = {}
) {
  let effectiveProfile = input.vehicleProfile ? { ...input.vehicleProfile } : null;

  if (effectiveProfile?.vehicleId) {
    const vehicle = await findVehicleById(effectiveProfile.vehicleId);
    if (!vehicle) {
      throw httpError(404, "VEHICLE_NOT_FOUND", "Vehicle not found");
    }
    if (effectiveProfile.type && effectiveProfile.type !== vehicle.type) {
      throw httpError(400, "INVALID_INPUT", "vehicleProfile.type does not match the specified vehicle");
    }
    effectiveProfile.type = vehicle.type;
  }

  return provider.getRoute({
    origin: input.origin,
    destination: input.destination,
    vehicleProfile: effectiveProfile,
    includeAlternatives: input.includeAlternatives
  });
}

/**
 * Evaluates a live GPS position against a planned GeoJSON route.
 */
export function evaluateRoute(input, env = process.env) {
  const configuredThreshold = Number(env.ROUTE_DEVIATION_THRESHOLD_METERS);
  const defaultThreshold = Number.isFinite(configuredThreshold) && configuredThreshold >= 50 && configuredThreshold <= 50000
    ? configuredThreshold
    : 500;

  return evaluateRouteDeviation({
    geometry: input.geometry,
    vehicleLocation: input.vehicleLocation,
    accuracyMeters: input.accuracyMeters,
    thresholdMeters: input.thresholdMeters ?? defaultThreshold
  });
}
