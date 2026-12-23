import assert from "node:assert/strict";
import test from "node:test";
import {
  extractShipmentEndpoints,
  formatRouteDistance,
  formatRouteDuration
} from "../src/lib/routeIntelligence.js";

test("extractShipmentEndpoints returns verified coordinates and null for missing fields", () => {
  const missing = extractShipmentEndpoints({
    origin: "Unknown City",
    destination: "Another City"
  });
  assert.equal(missing.origin, null);
  assert.equal(missing.destination, null);
  assert.equal(missing.hasVerifiedEndpoints, false);

  const verified = extractShipmentEndpoints({
    pickupLocation: { type: "Point", coordinates: [72.8777, 19.076] },
    destinationGeofence: { center: { type: "Point", coordinates: [77.209, 28.6139] }, radiusMeters: 500 }
  });
  assert.deepEqual(verified.origin, { latitude: 19.076, longitude: 72.8777 });
  assert.deepEqual(verified.destination, { latitude: 28.6139, longitude: 77.209 });
  assert.equal(verified.hasVerifiedEndpoints, true);
});

test("formatRouteDuration and formatRouteDistance format values cleanly", () => {
  assert.equal(formatRouteDuration(2700), "45m");
  assert.equal(formatRouteDuration(7200), "2h");
  assert.equal(formatRouteDuration(5400), "1h 30m");
  assert.equal(formatRouteDuration(-1), "—");

  assert.equal(formatRouteDistance(1415.23), "1415.2 km");
  assert.equal(formatRouteDistance(null), "—");
});
