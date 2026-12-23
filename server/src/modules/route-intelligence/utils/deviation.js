import { distanceMetersBetween } from "../../../utils/geofence.js";
import { isValidGeoJsonLineString } from "./polyline.js";

const DEFAULT_DEVIATION_THRESHOLD_METERS = 500;
const MAX_ACCURACY_SUPPRESSION_METERS = 1000;

/**
 * Projects point P(lat, lng) onto segment AB and returns the closest point and distance in meters.
 */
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

  let t = 0;
  if (lenSq > 0) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }

  const closestLat = latA + t * (latB - latA);
  const closestLng = lngA + t * (lngB - lngA);
  const distanceMeters = distanceMetersBetween(lat, lng, closestLat, closestLng);

  return {
    lat: closestLat,
    lng: closestLng,
    t,
    distanceMeters
  };
}

/**
 * Evaluates a vehicle's distance from a planned GeoJSON LineString route,
 * GPS-based route progress, and route-deviation status with GPS accuracy guarding.
 */
export function evaluateRouteDeviation({
  geometry,
  vehicleLocation,
  accuracyMeters = null,
  thresholdMeters = DEFAULT_DEVIATION_THRESHOLD_METERS
}) {
  if (!isValidGeoJsonLineString(geometry)) {
    throw new Error("geometry must be a valid GeoJSON LineString with at least 2 [lng, lat] points");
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
    throw new Error("vehicleLocation must contain valid finite latitude and longitude");
  }

  const coords = geometry.coordinates;
  let totalRouteMeters = 0;
  const segmentLengths = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const [lngA, latA] = coords[i];
    const [lngB, latB] = coords[i + 1];
    const segLen = distanceMetersBetween(latA, lngA, latB, lngB);
    segmentLengths.push(segLen);
    totalRouteMeters += segLen;
  }

  let bestDistance = Infinity;
  let bestPoint = { lat: coords[0][1], lng: coords[0][0] };
  let distanceAlongToBest = 0;
  let cumulative = 0;

  for (let i = 0; i < coords.length - 1; i += 1) {
    const [lngA, latA] = coords[i];
    const [lngB, latB] = coords[i + 1];
    const proj = closestPointOnSegment(lat, lng, latA, lngA, latB, lngB);
    if (proj.distanceMeters < bestDistance) {
      bestDistance = proj.distanceMeters;
      bestPoint = { lat: proj.lat, lng: proj.lng };
      distanceAlongToBest = cumulative + segmentLengths[i] * proj.t;
    }
    cumulative += segmentLengths[i];
  }

  const distanceFromRouteMeters = Math.round(bestDistance);
  const progressRatio = totalRouteMeters > 0
    ? Number(Math.max(0, Math.min(1, distanceAlongToBest / totalRouteMeters)).toFixed(4))
    : 0;
  const remainingDistanceMeters = Math.max(0, Math.round(totalRouteMeters - distanceAlongToBest));

  const validAccuracy = typeof accuracyMeters === "number" && Number.isFinite(accuracyMeters) && accuracyMeters >= 0
    ? Math.min(accuracyMeters, MAX_ACCURACY_SUPPRESSION_METERS)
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
    totalRouteMeters: Math.round(totalRouteMeters),
    remainingDistanceMeters
  };
}
