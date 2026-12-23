import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRouteGeometryFingerprint,
  buildVerifiedShipmentsRouteKey,
  classifyVehicleTelemetry,
  createLatestRequestController,
  evaluateVehicleRouteProgress,
  extractShipmentEndpoints,
  formatDistanceMeters,
  formatRouteDistance,
  formatRouteDuration,
  isValidCoordinatePair,
  isValidGeoJsonLineString,
  pruneStalePlannedRoutes,
  selectShipmentsForRouteLoading
} from "../src/lib/routeIntelligence.js";

test("extractShipmentEndpoints requires verified provenance for both pickupLocation and destinationGeofence", () => {
  const missing = extractShipmentEndpoints({
    origin: "Unknown City",
    destination: "Another City"
  });
  assert.equal(missing.origin, null);
  assert.equal(missing.destination, null);
  assert.equal(missing.hasUnverifiedOrigin, false);
  assert.equal(missing.hasUnverifiedDestination, false);
  assert.equal(missing.hasVerifiedEndpoints, false);

  const legacyUnverified = extractShipmentEndpoints({
    pickupLocation: { type: "Point", coordinates: [72.8777, 19.076] },
    destinationGeofence: { center: { type: "Point", coordinates: [77.209, 28.6139] }, radiusMeters: 500 }
  });
  assert.equal(legacyUnverified.origin, null);
  assert.equal(legacyUnverified.destination, null);
  assert.equal(legacyUnverified.hasUnverifiedOrigin, true);
  assert.equal(legacyUnverified.hasUnverifiedDestination, true);
  assert.equal(legacyUnverified.hasVerifiedEndpoints, false);

  const fallbackOrigin = extractShipmentEndpoints({
    pickupLocation: { type: "Point", coordinates: [72.8777, 19.076], source: "city_centroid_fallback" },
    destinationGeofence: { center: { type: "Point", coordinates: [77.209, 28.6139] }, radiusMeters: 500, source: "explicit" }
  });
  assert.equal(fallbackOrigin.origin, null);
  assert.equal(fallbackOrigin.hasUnverifiedOrigin, true);
  assert.equal(fallbackOrigin.hasVerifiedEndpoints, false);

  const verifiedZeroOrigin = extractShipmentEndpoints({
    pickupLocation: { type: "Point", coordinates: [0, 0], source: "explicit" },
    destinationGeofence: {
      center: { type: "Point", coordinates: [77.209, 28.6139] },
      radiusMeters: 500,
      source: "explicit"
    }
  });
  assert.deepEqual(verifiedZeroOrigin.origin, { latitude: 0, longitude: 0 });
  assert.deepEqual(verifiedZeroOrigin.destination, { latitude: 28.6139, longitude: 77.209 });
  assert.equal(verifiedZeroOrigin.hasUnverifiedOrigin, false);
  assert.equal(verifiedZeroOrigin.hasUnverifiedDestination, false);
  assert.equal(verifiedZeroOrigin.hasVerifiedEndpoints, true);
});

test("formatRouteDuration and formatRouteDistance format values cleanly", () => {
  assert.equal(formatRouteDuration(2700), "45m");
  assert.equal(formatRouteDuration(7200), "2h");
  assert.equal(formatRouteDuration(5400), "1h 30m");
  assert.equal(formatRouteDuration(-1), "—");

  assert.equal(formatRouteDistance(1415.23), "1415.2 km");
  assert.equal(formatRouteDistance(null), "—");
  assert.equal(formatDistanceMeters(420), "420 m");
  assert.equal(formatDistanceMeters(1500), "1.5 km");
});

test("isValidGeoJsonLineString and classifyVehicleTelemetry validate coordinates and live/stale/offline states", () => {
  assert.equal(isValidCoordinatePair([72.8777, 19.076]), true);
  assert.equal(isValidCoordinatePair([19.076, 95.5]), false);
  assert.equal(isValidGeoJsonLineString({ type: "LineString", coordinates: [[72.8, 19.0], [73.8, 18.5]] }), true);
  assert.equal(isValidGeoJsonLineString(null), false);

  const now = Date.now();
  assert.equal(
    classifyVehicleTelemetry({ lastLocation: { coordinates: [72.8, 19.0] }, lastTelemetryAt: new Date(now - 60_000) }, now).status,
    "live"
  );
  assert.equal(
    classifyVehicleTelemetry({ lastLocation: { coordinates: [72.8, 19.0] }, lastTelemetryAt: new Date(now - 25 * 60_000) }, now).status,
    "stale"
  );
  assert.equal(
    classifyVehicleTelemetry({ lastLocation: { coordinates: [72.8, 19.0] }, lastTelemetryAt: new Date(now - 90 * 60_000) }, now).status,
    "offline"
  );
  assert.equal(
    classifyVehicleTelemetry({ lastLocation: { coordinates: [999, 19.0] }, lastTelemetryAt: new Date(now) }, now).hasValidLocation,
    false
  );
});

test("evaluateVehicleRouteProgress handles unavailable route data and detects route deviation", () => {
  assert.equal(
    evaluateVehicleRouteProgress({ geometry: null, vehicleLocation: { latitude: 19.076, longitude: 72.8777 } }),
    null
  );

  const res = evaluateVehicleRouteProgress({
    geometry: { type: "LineString", coordinates: [[72.8777, 19.076], [73.0, 19.076]] },
    vehicleLocation: { latitude: 19.096, longitude: 72.93885 },
    thresholdMeters: 500
  });
  assert.equal(res.status, "deviated");
  assert.equal(res.deviated, true);
  assert.ok(res.progressRatio > 0.45 && res.progressRatio < 0.55);
});

test("buildVerifiedShipmentsRouteKey changes when endpoint coordinates change for the same shipment ID", () => {
  const s1 = {
    _id: "ship-1",
    pickupLocation: { type: "Point", coordinates: [72.8777, 19.076], source: "explicit" },
    destinationGeofence: { center: { type: "Point", coordinates: [73.8567, 18.5204] }, source: "explicit" }
  };
  const s1Moved = {
    _id: "ship-1",
    pickupLocation: { type: "Point", coordinates: [72.9001, 19.1001], source: "explicit" },
    destinationGeofence: { center: { type: "Point", coordinates: [73.8567, 18.5204] }, source: "explicit" }
  };

  const k1 = buildVerifiedShipmentsRouteKey(selectShipmentsForRouteLoading([s1]).selected);
  const k2 = buildVerifiedShipmentsRouteKey(selectShipmentsForRouteLoading([s1Moved]).selected);
  assert.notEqual(k1, k2);
});

test("selectShipmentsForRouteLoading prioritizes selected vehicle and delayed shipments and reports omittedCount", () => {
  const mkShipment = (id, status, vehicleId = null) => ({
    _id: id,
    status,
    dispatch: vehicleId ? { vehicle: vehicleId } : null,
    pickupLocation: { type: "Point", coordinates: [72.8777, 19.076], source: "explicit" },
    destinationGeofence: { center: { type: "Point", coordinates: [73.8567, 18.5204] }, source: "explicit" }
  });

  const list = [
    mkShipment("s1", "in_transit", "v1"),
    mkShipment("s2", "delayed", "v2"),
    mkShipment("s3", "picked_up", "v3")
  ];

  const result = selectShipmentsForRouteLoading(list, { maxRoutes: 2, priorityVehicleId: "v3" });
  assert.equal(result.totalVerifiedCount, 3);
  assert.equal(result.omittedCount, 1);
  assert.deepEqual(result.selected.map((i) => i.shipment._id), ["s3", "s2"]);
});

test("buildRouteGeometryFingerprint detects path changes even with identical coordinate count", () => {
  const routeA = {
    distanceMeters: 12000,
    bounds: { minLat: 19.0, minLng: 72.8, maxLat: 19.1, maxLng: 73.0 },
    geometry: {
      type: "LineString",
      coordinates: [[72.8, 19.0], [72.9, 19.05], [73.0, 19.1]]
    }
  };
  const routeB = {
    distanceMeters: 12500,
    bounds: { minLat: 19.0, minLng: 72.8, maxLat: 19.15, maxLng: 73.0 },
    geometry: {
      type: "LineString",
      coordinates: [[72.8, 19.0], [72.9, 19.15], [73.0, 19.1]]
    }
  };

  assert.notEqual(buildRouteGeometryFingerprint(routeA), buildRouteGeometryFingerprint(routeB));
  assert.equal(buildRouteGeometryFingerprint(null), "invalid");
});

test("createLatestRequestController aborts obsolete requests and preserves latest owner", () => {
  const ctrl = createLatestRequestController();
  const reqA = ctrl.begin();
  assert.equal(reqA.signal.aborted, false);
  assert.equal(reqA.isCurrent(), true);

  const reqB = ctrl.begin();
  assert.equal(reqA.signal.aborted, true);
  assert.equal(reqA.isCurrent(), false);
  assert.equal(reqB.signal.aborted, false);
  assert.equal(reqB.isCurrent(), true);
});

test("pruneStalePlannedRoutes clears changed-endpoint routes while keeping unaffected routes", () => {
  const validGeometry = { type: "LineString", coordinates: [[72.8, 19.0], [73.8, 18.5]] };
  const prev = {
    "s-affected": { endpointKey: "19,72.8->18.5,73.8", route: { geometry: validGeometry } },
    "s-unaffected": { endpointKey: "20,73->21,74", route: { geometry: validGeometry } }
  };

  const verifiedItems = [
    {
      shipment: { _id: "s-affected" },
      endpoints: { origin: { latitude: 19.2, longitude: 72.9 }, destination: { latitude: 18.5, longitude: 73.8 } }
    },
    {
      shipment: { _id: "s-unaffected" },
      endpoints: { origin: { latitude: 20, longitude: 73 }, destination: { latitude: 21, longitude: 74 } }
    }
  ];

  const pruned = pruneStalePlannedRoutes(prev, verifiedItems);
  assert.equal(pruned["s-affected"], undefined);
  assert.deepEqual(pruned["s-unaffected"], prev["s-unaffected"]);
});
