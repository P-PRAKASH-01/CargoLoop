import assert from "node:assert/strict";
import test from "node:test";
import {
  extractShipmentEndpoints,
  formatRouteDistance,
  formatRouteDuration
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
});
