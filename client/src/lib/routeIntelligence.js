import { apiRequest } from "./api.js";

/**
 * Extracts verified pickup and destination coordinates from a shipment record.
 * Returns null for missing coordinates; never fabricates or hashes coordinates.
 */
export function extractShipmentEndpoints(shipment) {
  const pickupCoords = shipment?.pickupLocation?.coordinates;
  const destCoords = shipment?.destinationGeofence?.center?.coordinates;

  const origin = Array.isArray(pickupCoords)
    && pickupCoords.length === 2
    && Number.isFinite(pickupCoords[0])
    && Number.isFinite(pickupCoords[1])
    ? { latitude: pickupCoords[1], longitude: pickupCoords[0] }
    : null;

  const destination = Array.isArray(destCoords)
    && destCoords.length === 2
    && Number.isFinite(destCoords[0])
    && Number.isFinite(destCoords[1])
    ? { latitude: destCoords[1], longitude: destCoords[0] }
    : null;

  return {
    origin,
    destination,
    hasVerifiedEndpoints: Boolean(origin && destination)
  };
}

/**
 * Formats a duration in seconds into a concise human-readable string.
 */
export function formatRouteDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/**
 * Formats route distance in kilometers.
 */
export function formatRouteDistance(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return "—";
  return `${distanceKm.toFixed(1)} km`;
}

/**
 * Requests a normalized route preview from the CargoLoop Route Intelligence API.
 */
export function requestRoutePreview(
  { origin, destination, vehicleProfile = null, includeAlternatives = true },
  { signal } = {}
) {
  const body = {
    origin,
    destination,
    includeAlternatives
  };
  if (vehicleProfile) {
    body.vehicleProfile = vehicleProfile;
  }

  return apiRequest("/route-intelligence/preview", {
    method: "POST",
    body,
    signal
  });
}
