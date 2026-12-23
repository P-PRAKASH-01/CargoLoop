import { apiRequest } from "./api.js";

const VERIFIED_COORDINATE_SOURCES = new Set(["explicit", "verified_facility"]);
const STALE_TELEMETRY_MS = 15 * 60 * 1000;
const OFFLINE_TELEMETRY_MS = 60 * 60 * 1000;
const EARTH_RADIUS_METERS = 6_371_000;

/**
 * Validates a [lng, lat] coordinate pair.
 */
export function isValidCoordinatePair(coords) {
  return (
    Array.isArray(coords)
    && coords.length === 2
    && typeof coords[0] === "number"
    && typeof coords[1] === "number"
    && Number.isFinite(coords[0])
    && Number.isFinite(coords[1])
    && coords[0] >= -180
    && coords[0] <= 180
    && coords[1] >= -90
    && coords[1] <= 90
  );
}

/**
 * Validates a GeoJSON LineString geometry with [lng, lat] coordinates.
 */
export function isValidGeoJsonLineString(geometry) {
  if (!geometry || typeof geometry !== "object" || geometry.type !== "LineString") {
    return false;
  }
  if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
    return false;
  }
  return geometry.coordinates.every(isValidCoordinatePair);
}

/**
 * Classifies vehicle telemetry into "live", "stale", or "offline" without
 * presenting invalid coordinates as authoritative.
 */
export function classifyVehicleTelemetry(vehicle, nowMs = Date.now()) {
  if (!vehicle || !isValidCoordinatePair(vehicle.lastLocation?.coordinates)) {
    return { status: "offline", isStale: true, hasValidLocation: false };
  }
  const lastMs = vehicle.lastTelemetryAt ? new Date(vehicle.lastTelemetryAt).valueOf() : 0;
  if (!lastMs || Number.isNaN(lastMs)) {
    return { status: "offline", isStale: true, hasValidLocation: true };
  }
  const ageMs = nowMs - lastMs;
  if (ageMs > OFFLINE_TELEMETRY_MS) {
    return { status: "offline", isStale: true, hasValidLocation: true };
  }
  if (ageMs > STALE_TELEMETRY_MS || vehicle.isStale === true) {
    return { status: "stale", isStale: true, hasValidLocation: true };
  }
  return { status: "live", isStale: false, hasValidLocation: true };
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function closestPointOnSegment(lat, lng, latA, lngA, latB, lngB) {
  const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
  const ax = lngA * cosLat;
  const ay = latA;
  const bx = lngB * cosLat;
  const by = latB;
  const px = lng * cosLat;
  const py = lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;

  const closestLat = latA + t * (latB - latA);
  const closestLng = lngA + t * (lngB - lngA);
  return {
    lat: closestLat,
    lng: closestLng,
    t,
    distanceMeters: haversineMeters(lat, lng, closestLat, closestLng)
  };
}

/**
 * Computes GPS-based progress along a planned GeoJSON LineString and detects
 * route deviation while guarding against GPS accuracy noise.
 */
export function evaluateVehicleRouteProgress({
  geometry,
  vehicleLocation,
  accuracyMeters = null,
  thresholdMeters = 500
}) {
  if (!isValidGeoJsonLineString(geometry)) {
    return null;
  }
  const lat = vehicleLocation?.latitude;
  const lng = vehicleLocation?.longitude;
  if (
    typeof lat !== "number"
    || typeof lng !== "number"
    || !Number.isFinite(lat)
    || !Number.isFinite(lng)
    || lat < -90
    || lat > 90
    || lng < -180
    || lng > 180
  ) {
    return null;
  }

  const coords = geometry.coordinates;
  let totalRouteMeters = 0;
  const segLengths = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const [lngA, latA] = coords[i];
    const [lngB, latB] = coords[i + 1];
    const len = haversineMeters(latA, lngA, latB, lngB);
    segLengths.push(len);
    totalRouteMeters += len;
  }

  let bestDistance = Infinity;
  let bestPoint = { lat: coords[0][1], lng: coords[0][0] };
  let distanceAlong = 0;
  let cumulative = 0;

  for (let i = 0; i < coords.length - 1; i += 1) {
    const [lngA, latA] = coords[i];
    const [lngB, latB] = coords[i + 1];
    const proj = closestPointOnSegment(lat, lng, latA, lngA, latB, lngB);
    if (proj.distanceMeters < bestDistance) {
      bestDistance = proj.distanceMeters;
      bestPoint = { lat: proj.lat, lng: proj.lng };
      distanceAlong = cumulative + segLengths[i] * proj.t;
    }
    cumulative += segLengths[i];
  }

  const distanceFromRouteMeters = Math.round(bestDistance);
  const progressRatio = totalRouteMeters > 0
    ? Number(Math.max(0, Math.min(1, distanceAlong / totalRouteMeters)).toFixed(4))
    : 0;
  const remainingDistanceMeters = Math.max(0, Math.round(totalRouteMeters - distanceAlong));

  const validAccuracy = typeof accuracyMeters === "number" && Number.isFinite(accuracyMeters) && accuracyMeters >= 0
    ? Math.min(accuracyMeters, 1000)
    : 0;
  const rawExceeded = distanceFromRouteMeters > thresholdMeters;
  const suppressedByAccuracy = rawExceeded && validAccuracy > 0 && distanceFromRouteMeters <= thresholdMeters + validAccuracy;
  const deviated = rawExceeded && !suppressedByAccuracy;

  return {
    status: deviated ? "deviated" : suppressedByAccuracy ? "uncertain_gps" : "on_route",
    deviated,
    suppressedByAccuracy,
    distanceFromRouteMeters,
    thresholdMeters,
    nearestRoutePoint: {
      latitude: Number(bestPoint.lat.toFixed(6)),
      longitude: Number(bestPoint.lng.toFixed(6))
    },
    progressRatio,
    remainingDistanceMeters
  };
}

export function formatDistanceMeters(meters) {
  if (!Number.isFinite(meters) || meters < 0) return "—";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export const MAX_CONCURRENT_FLEET_ROUTES = 10;

const ROUTE_PRIORITY_WEIGHT = {
  delayed: 0,
  out_for_delivery: 1,
  in_transit: 2,
  picked_up: 3
};

/**
 * Selects verified shipments for fleet-wide road route loading using an intentional
 * priority order (selected vehicle/shipment first, then delayed/active shipments by
 * expected delivery) up to maxRoutes, returning omittedCount for UI transparency.
 */
export function selectShipmentsForRouteLoading(
  shipments = [],
  { maxRoutes = MAX_CONCURRENT_FLEET_ROUTES, priorityVehicleId = null } = {}
) {
  const verified = shipments
    .map((s) => ({ shipment: s, endpoints: extractShipmentEndpoints(s) }))
    .filter((item) => item.endpoints.hasVerifiedEndpoints);

  const sorted = [...verified].sort((a, b) => {
    const aMatch = priorityVehicleId
      && String(a.shipment.dispatch?.vehicle?._id || a.shipment.dispatch?.vehicle || "") === String(priorityVehicleId);
    const bMatch = priorityVehicleId
      && String(b.shipment.dispatch?.vehicle?._id || b.shipment.dispatch?.vehicle || "") === String(priorityVehicleId);
    if (aMatch !== bMatch) return aMatch ? -1 : 1;

    const aWeight = ROUTE_PRIORITY_WEIGHT[a.shipment.status] ?? 4;
    const bWeight = ROUTE_PRIORITY_WEIGHT[b.shipment.status] ?? 4;
    if (aWeight !== bWeight) return aWeight - bWeight;

    const aDue = a.shipment.expectedDelivery ? new Date(a.shipment.expectedDelivery).valueOf() : Infinity;
    const bDue = b.shipment.expectedDelivery ? new Date(b.shipment.expectedDelivery).valueOf() : Infinity;
    return aDue - bDue;
  });

  const selected = sorted.slice(0, maxRoutes);
  return {
    selected,
    totalVerifiedCount: verified.length,
    omittedCount: Math.max(0, verified.length - selected.length)
  };
}

/**
 * Builds a deterministic dependency key incorporating shipment IDs AND their
 * pickup/destination coordinates so coordinate edits trigger route recalculation.
 */
export function buildVerifiedShipmentsRouteKey(verifiedItems = []) {
  return verifiedItems
    .map(({ shipment, endpoints }) => (
      `${shipment._id}:${endpoints.origin.latitude},${endpoints.origin.longitude}->${endpoints.destination.latitude},${endpoints.destination.longitude}`
    ))
    .join("|");
}

/**
 * Computes a deterministic fingerprint for a normalized route geometry so
 * viewport fitting detects path changes even when coordinate count is identical.
 */
export function buildRouteGeometryFingerprint(route) {
  if (!route || !isValidGeoJsonLineString(route.geometry)) {
    return "invalid";
  }
  const coords = route.geometry.coordinates;
  const first = coords[0];
  const mid = coords[Math.floor(coords.length / 2)];
  const last = coords[coords.length - 1];
  const b = route.bounds
    ? `${route.bounds.minLat},${route.bounds.minLng},${route.bounds.maxLat},${route.bounds.maxLng}`
    : "nobounds";
  return `${coords.length}:${route.distanceMeters ?? 0}:${b}:${first.join(",")}|${mid.join(",")}|${last.join(",")}`;
}

/**
 * Removes cached routes whose endpoint coordinates have changed or that are no
 * longer in the active verified selection, while preserving unaffected routes.
 */
export function pruneStalePlannedRoutes(prevRoutesByShipment = {}, verifiedItems = []) {
  const next = {};
  for (const { shipment, endpoints } of verifiedItems) {
    const endpointKey = `${endpoints.origin.latitude},${endpoints.origin.longitude}->${endpoints.destination.latitude},${endpoints.destination.longitude}`;
    const existing = prevRoutesByShipment[shipment._id];
    if (existing && existing.endpointKey === endpointKey && isValidGeoJsonLineString(existing.route?.geometry)) {
      next[shipment._id] = existing;
    }
  }
  return next;
}

/**
 * Guards asynchronous requests (such as rapid vehicle breadcrumb selections)
 * by aborting obsolete in-flight requests and checking sequence ownership.
 */
export function createLatestRequestController() {
  let latestToken = 0;
  let activeController = null;

  return {
    begin() {
      if (activeController) {
        activeController.abort();
      }
      latestToken += 1;
      const token = latestToken;
      activeController = new AbortController();
      return {
        token,
        signal: activeController.signal,
        isCurrent: () => token === latestToken
      };
    },
    abort() {
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      latestToken += 1;
    }
  };
}

/**
 * Extracts verified pickup and destination coordinates from a shipment record.
 * Returns null for missing or unverified/legacy-fallback coordinates; never fabricates coordinates.
 */
export function extractShipmentEndpoints(shipment) {
  const pickupLocation = shipment?.pickupLocation;
  const pickupCoords = pickupLocation?.coordinates;
  const destGeofence = shipment?.destinationGeofence;
  const destCoords = destGeofence?.center?.coordinates;

  const hasRawOrigin = Array.isArray(pickupCoords)
    && pickupCoords.length === 2
    && Number.isFinite(pickupCoords[0])
    && Number.isFinite(pickupCoords[1]);

  const isVerifiedOrigin = hasRawOrigin && VERIFIED_COORDINATE_SOURCES.has(pickupLocation?.source);
  const origin = isVerifiedOrigin
    ? { latitude: pickupCoords[1], longitude: pickupCoords[0] }
    : null;

  const hasRawDestination = Array.isArray(destCoords)
    && destCoords.length === 2
    && Number.isFinite(destCoords[0])
    && Number.isFinite(destCoords[1]);

  const isVerifiedDestination = hasRawDestination && VERIFIED_COORDINATE_SOURCES.has(destGeofence?.source);
  const destination = isVerifiedDestination
    ? { latitude: destCoords[1], longitude: destCoords[0] }
    : null;

  return {
    origin,
    destination,
    hasUnverifiedOrigin: Boolean(hasRawOrigin && !isVerifiedOrigin),
    hasUnverifiedDestination: Boolean(hasRawDestination && !isVerifiedDestination),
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
