import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../src/app.js";
import { createAccessToken } from "../src/middleware/auth.js";
import Shipment from "../src/models/Shipment.js";
import User from "../src/models/User.js";
import Vehicle from "../src/models/Vehicle.js";
import {
  computeBounds,
  decodePolyline6,
  evaluateRouteDeviation,
  isValidGeoJsonLineString,
  parseRouteEvaluateInput,
  parseRoutePreviewInput,
  resolveValhallaCosting
} from "../src/modules/route-intelligence/index.js";
import { parseShipmentCreateInput } from "../src/validation/shipments.js";

// Encodes [lat, lng] pairs into precision-6 polyline for test fixtures.
function encodePolyline6(points) {
  let prevLat = 0;
  let prevLng = 0;
  let out = "";

  const encodeValue = (val) => {
    let v = val < 0 ? ~(val << 1) : val << 1;
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };

  for (const [lat, lng] of points) {
    const iLat = Math.round(lat * 1e6);
    const iLng = Math.round(lng * 1e6);
    encodeValue(iLat - prevLat);
    encodeValue(iLng - prevLng);
    prevLat = iLat;
    prevLng = iLng;
  }
  return out;
}

test("decodePolyline6 and computeBounds decode precision-6 Valhalla shapes into GeoJSON [lng, lat]", () => {
  const encoded = encodePolyline6([
    [19.076, 72.8777],
    [19.1, 72.9],
    [28.6139, 77.209]
  ]);
  const coords = decodePolyline6(encoded);
  assert.equal(coords.length, 3);
  assert.deepEqual(coords[0], [72.8777, 19.076]);
  assert.deepEqual(coords[2], [77.209, 28.6139]);

  const bounds = computeBounds(coords);
  assert.deepEqual(bounds, {
    minLat: 19.076,
    minLng: 72.8777,
    maxLat: 28.6139,
    maxLng: 77.209
  });
});

test("isValidGeoJsonLineString validates GeoJSON structure and rejects swapped [lat, lng] coordinates", () => {
  assert.equal(
    isValidGeoJsonLineString({
      type: "LineString",
      coordinates: [[72.8777, 19.076], [73.8567, 18.5204]]
    }),
    true
  );

  // Swapped [lat, lng] where lng > 90 as latitude -> invalid
  assert.equal(
    isValidGeoJsonLineString({
      type: "LineString",
      coordinates: [[19.076, 95.5], [18.5204, 73.8567]]
    }),
    false
  );

  assert.equal(isValidGeoJsonLineString({ type: "Point", coordinates: [72.87, 19.07] }), false);
  assert.equal(isValidGeoJsonLineString({ type: "LineString", coordinates: [[72.87, 19.07]] }), false);
  assert.equal(isValidGeoJsonLineString(null), false);
});

test("evaluateRouteDeviation computes on-route progress, off-route deviation, and GPS accuracy suppression", () => {
  const route = {
    type: "LineString",
    coordinates: [
      [72.8777, 19.076],
      [73.0, 19.076]
    ]
  };

  // On route (midpoint)
  const onRoute = evaluateRouteDeviation({
    geometry: route,
    vehicleLocation: { latitude: 19.076, longitude: 72.93885 },
    thresholdMeters: 500
  });
  assert.equal(onRoute.status, "on_route");
  assert.equal(onRoute.deviated, false);
  assert.ok(onRoute.distanceFromRouteMeters < 10);
  assert.ok(onRoute.progressRatio > 0.45 && onRoute.progressRatio < 0.55);

  // Off route (~2.2 km north) with tight accuracy -> deviated
  const offRoute = evaluateRouteDeviation({
    geometry: route,
    vehicleLocation: { latitude: 19.096, longitude: 72.93885 },
    accuracyMeters: 15,
    thresholdMeters: 500
  });
  assert.equal(offRoute.status, "deviated");
  assert.equal(offRoute.deviated, true);
  assert.equal(offRoute.suppressedByAccuracy, false);
  assert.ok(offRoute.distanceFromRouteMeters > 2000);

  // Slightly beyond threshold (600m) but GPS accuracy is 250m -> suppressed (uncertain_gps)
  const uncertain = evaluateRouteDeviation({
    geometry: route,
    vehicleLocation: { latitude: 19.0814, longitude: 72.93885 },
    accuracyMeters: 250,
    thresholdMeters: 500
  });
  assert.equal(uncertain.status, "uncertain_gps");
  assert.equal(uncertain.deviated, false);
  assert.equal(uncertain.suppressedByAccuracy, true);
});

test("parseRouteEvaluateInput rejects invalid GeoJSON or vehicle coordinates", () => {
  assert.throws(
    () => parseRouteEvaluateInput({
      geometry: { type: "LineString", coordinates: [[72.8, 19.0]] },
      vehicleLocation: { latitude: 19.0, longitude: 72.8 }
    }),
    { status: 400, code: "INVALID_INPUT" }
  );
  assert.throws(
    () => parseRouteEvaluateInput({
      geometry: { type: "LineString", coordinates: [[72.8, 19.0], [73.8, 18.5]] },
      vehicleLocation: { latitude: null, longitude: 72.8 }
    }),
    { status: 400, code: "INVALID_INPUT" }
  );
});

test("resolveValhallaCosting distinguishes standard, generic_truck, and authoritative verified_truck profiles", () => {
  const standard = resolveValhallaCosting(null);
  assert.equal(standard.costing, "auto");
  assert.equal(standard.profileMode, "standard");
  assert.equal(standard.compatibilityStatus, "not_verified");

  const van = resolveValhallaCosting({ type: "van" });
  assert.equal(van.costing, "auto");
  assert.equal(van.profileMode, "standard");
  assert.equal(van.compatibilityStatus, "not_verified");

  const genericTruck = resolveValhallaCosting({ type: "box_truck" });
  assert.equal(genericTruck.costing, "truck");
  assert.equal(genericTruck.profileMode, "generic_truck");
  assert.equal(genericTruck.compatibilityStatus, "not_verified");
  assert.equal(genericTruck.costingOptions, undefined);

  // Client-supplied verifiedSpecs property must be ignored; only _authoritativeVerifiedSpecs counts
  const spoofedTruck = resolveValhallaCosting({
    type: "semi_trailer",
    verifiedSpecs: { heightMeters: 4.1, widthMeters: 2.55, lengthMeters: 16.5, grossWeightTons: 38 }
  });
  assert.equal(spoofedTruck.profileMode, "generic_truck");
  assert.equal(spoofedTruck.compatibilityStatus, "not_verified");
  assert.equal(spoofedTruck.costingOptions, undefined);

  const verifiedTruck = resolveValhallaCosting({
    type: "semi_trailer",
    _authoritativeVerifiedSpecs: {
      heightMeters: 4.1,
      widthMeters: 2.55,
      lengthMeters: 16.5,
      grossWeightTons: 38,
      axleLoadTons: 10,
      axleCount: 5
    }
  });
  assert.equal(verifiedTruck.costing, "truck");
  assert.equal(verifiedTruck.profileMode, "verified_truck");
  assert.equal(verifiedTruck.compatibilityStatus, "verified");
  assert.deepEqual(verifiedTruck.costingOptions, {
    truck: {
      height: 4.1,
      width: 2.55,
      length: 16.5,
      weight: 38,
      axle_load: 10,
      axle_count: 5
    }
  });
});

test("parseRoutePreviewInput enforces numeric coordinates, preserves 0/boundary values, and rejects verifiedSpecs", () => {
  const zeroAndBoundary = parseRoutePreviewInput({
    origin: { latitude: 0, longitude: 0 },
    destination: { latitude: -90, longitude: 180 }
  });
  assert.deepEqual(zeroAndBoundary.origin, { latitude: 0, longitude: 0 });
  assert.deepEqual(zeroAndBoundary.destination, { latitude: -90, longitude: 180 });

  for (const badLat of [null, "", "19.076", NaN, Infinity, true, 90.0001, -90.0001]) {
    assert.throws(
      () => parseRoutePreviewInput({
        origin: { latitude: badLat, longitude: 72 },
        destination: { latitude: 28, longitude: 77 }
      }),
      { status: 400, code: "INVALID_INPUT" }
    );
  }

  for (const badLng of [null, "", "72.877", NaN, false, 180.0001, -180.0001]) {
    assert.throws(
      () => parseRoutePreviewInput({
        origin: { latitude: 19, longitude: badLng },
        destination: { latitude: 28, longitude: 77 }
      }),
      { status: 400, code: "INVALID_INPUT" }
    );
  }

  assert.throws(
    () => parseRoutePreviewInput({
      origin: { latitude: 19.076, longitude: 72.8777 },
      destination: { latitude: 19.076, longitude: 72.8777 }
    }),
    { status: 400, code: "INVALID_INPUT" }
  );

  // Client-supplied verifiedSpecs and capacityKg must both be rejected
  assert.throws(
    () => parseRoutePreviewInput({
      origin: { latitude: 19.076, longitude: 72.8777 },
      destination: { latitude: 28.6139, longitude: 77.209 },
      vehicleProfile: {
        type: "box_truck",
        verifiedSpecs: { heightMeters: 4, widthMeters: 2.5, lengthMeters: 10, grossWeightTons: 18 }
      }
    }),
    { status: 400, code: "INVALID_INPUT" }
  );

  assert.throws(
    () => parseRoutePreviewInput({
      origin: { latitude: 19.076, longitude: 72.8777 },
      destination: { latitude: 28.6139, longitude: 77.209 },
      vehicleProfile: { type: "box_truck", capacityKg: 10000 }
    }),
    { status: 400, code: "INVALID_INPUT" }
  );
});

test("parseShipmentCreateInput enforces strict numeric coordinates for pickupLocation and destinationGeofence", () => {
  const zeroCoords = parseShipmentCreateInput({
    origin: "Null Island Dock",
    destination: "Boundary Port",
    senderName: "Sender",
    recipientName: "Recipient",
    pickupLocation: { latitude: 0, longitude: 0 },
    destinationGeofence: { latitude: -90, longitude: 180, radiusMeters: 50 }
  });
  assert.deepEqual(zeroCoords.pickupLocation, { type: "Point", coordinates: [0, 0], source: "explicit" });
  assert.equal(zeroCoords.destinationGeofence.source, "explicit");
  assert.deepEqual(zeroCoords.destinationGeofence.center.coordinates, [180, -90]);

  for (const bad of [null, "", "19.0", true, false, NaN, Infinity, 90.1, -90.1]) {
    assert.throws(
      () => parseShipmentCreateInput({
        origin: "A",
        destination: "B",
        senderName: "S",
        recipientName: "R",
        pickupLocation: { latitude: bad, longitude: 72 }
      }),
      { status: 400, code: "INVALID_INPUT" }
    );
    assert.throws(
      () => parseShipmentCreateInput({
        origin: "A",
        destination: "B",
        senderName: "S",
        recipientName: "R",
        destinationGeofence: { latitude: bad, longitude: 72 }
      }),
      { status: 400, code: "INVALID_INPUT" }
    );
  }

  for (const badLng of [null, "", "72.8", true, NaN, 180.1, -180.1]) {
    assert.throws(
      () => parseShipmentCreateInput({
        origin: "A",
        destination: "B",
        senderName: "S",
        recipientName: "R",
        pickupLocation: { latitude: 19, longitude: badLng }
      }),
      { status: 400, code: "INVALID_INPUT" }
    );
    assert.throws(
      () => parseShipmentCreateInput({
        origin: "A",
        destination: "B",
        senderName: "S",
        recipientName: "R",
        destinationGeofence: { latitude: 19, longitude: badLng }
      }),
      { status: 400, code: "INVALID_INPUT" }
    );
  }
});

test("Route Intelligence API: auth, success, alternatives, provider failures, timeouts, and pickupLocation", async () => {
  process.env.JWT_SECRET = "test-jwt-secret-that-is-at-least-32-bytes-long";
  const prevValhallaUrl = process.env.VALHALLA_BASE_URL;
  const prevValhallaTimeout = process.env.VALHALLA_TIMEOUT_MS;

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  let valhallaBehavior = "ok";
  let lastValhallaRequest = null;

  const mockValhalla = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    lastValhallaRequest = JSON.parse(Buffer.concat(chunks).toString("utf8"));

    if (valhallaBehavior === "timeout") {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ trip: { legs: [] } }));
      return;
    }

    if (valhallaBehavior === "slow_body") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"trip":{"summary":');
      await new Promise((resolve) => setTimeout(resolve, 1500));
      res.end('{"length":10,"time":60},"legs":[]}}');
      return;
    }

    if (valhallaBehavior === "error500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "internal" }));
      return;
    }

    if (valhallaBehavior === "no_route") {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error_code: 171, error: "No suitable edges near location" }));
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      trip: {
        summary: { length: 1415.23, time: 82440 },
        legs: [{
          shape: encodePolyline6([
            [19.076, 72.8777],
            [23.0225, 72.5714],
            [28.6139, 77.209]
          ])
        }]
      },
      alternates: [
        {
          trip: {
            summary: { length: 1468.5, time: 86100 },
            legs: [{
              shape: encodePolyline6([
                [19.076, 72.8777],
                [22.7196, 75.8577],
                [28.6139, 77.209]
              ])
            }]
          }
        }
      ]
    }));
  });

  await new Promise((resolve) => mockValhalla.listen(0, "127.0.0.1", resolve));
  const valhallaOrigin = `http://127.0.0.1:${mockValhalla.address().port}`;

  const httpServer = createServer(app);
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const apiOrigin = `http://127.0.0.1:${httpServer.address().port}`;

  try {
    const adminUser = await User.create({
      name: "Admin User",
      email: "ri-admin@example.com",
      passwordHash: "hash-placeholder",
      role: "admin",
      sessionVersion: 1
    });
    const adminToken = createAccessToken(adminUser._id, adminUser.sessionVersion);

    const vehicle = await Vehicle.create({
      unitCode: "TRK-RI-01",
      licensePlate: "MH12RI0001",
      type: "box_truck",
      capacityKg: 12000,
      homeHub: "Mumbai"
    });

    // 1. Unauthenticated request -> 401
    const unauthRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(unauthRes.status, 401);

    // 2. Unconfigured VALHALLA_BASE_URL -> 503
    delete process.env.VALHALLA_BASE_URL;
    const unconfRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(unconfRes.status, 503);
    const unconfJson = await unconfRes.json();
    assert.equal(unconfJson.error.code, "ROUTING_NOT_CONFIGURED");

    // Configure mock Valhalla URL
    process.env.VALHALLA_BASE_URL = valhallaOrigin;
    process.env.VALHALLA_TIMEOUT_MS = "1000";

    // 3. Invalid input -> 400
    const invalidRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: "bad", longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(invalidRes.status, 400);

    // 4. Success with vehicleId -> generic_truck + not_verified (never uses capacityKg as weight)
    const okRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 },
        vehicleProfile: { vehicleId: String(vehicle._id) },
        includeAlternatives: true
      })
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.success, true);
    assert.equal(okJson.data.provider.name, "valhalla");
    assert.equal(okJson.data.provider.costing, "truck");
    assert.equal(okJson.data.provider.profileMode, "generic_truck");
    assert.equal(okJson.data.provider.compatibilityStatus, "not_verified");
    assert.equal(okJson.data.primaryRoute.geometry.type, "LineString");
    assert.equal(okJson.data.primaryRoute.geometry.coordinates.length, 3);
    assert.equal(okJson.data.primaryRoute.distanceKm, 1415.23);
    assert.equal(okJson.data.primaryRoute.durationSeconds, 82440);
    assert.equal(okJson.data.alternatives.length, 1);
    assert.equal(lastValhallaRequest.costing_options, undefined);

    // 5. Provider no-route -> 422
    valhallaBehavior = "no_route";
    const noRouteRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(noRouteRes.status, 422);

    // 6. Provider 500 -> 502
    valhallaBehavior = "error500";
    const errRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(errRes.status, 502);

    // 7. Provider timeout -> 504
    valhallaBehavior = "timeout";
    const timeoutRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(timeoutRes.status, 504);

    // 7b. Slow provider response body -> 504
    valhallaBehavior = "slow_body";
    const slowBodyRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 }
      })
    });
    assert.equal(slowBodyRes.status, 504);

    // 7c. Unknown vehicleId -> 404 VEHICLE_NOT_FOUND
    valhallaBehavior = "ok";
    const missingVehicleRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 },
        vehicleProfile: { vehicleId: new mongoose.Types.ObjectId().toString() }
      })
    });
    assert.equal(missingVehicleRes.status, 404);

    // 7d. vehicleId + conflicting type -> 400 INVALID_INPUT
    const mismatchRes = await fetch(`${apiOrigin}/api/route-intelligence/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: { latitude: 19.076, longitude: 72.8777 },
        destination: { latitude: 28.6139, longitude: 77.209 },
        vehicleProfile: { vehicleId: String(vehicle._id), type: "van" }
      })
    });
    assert.equal(mismatchRes.status, 400);

    // 8. Shipment creation: city-centre hub strings must NOT auto-populate pickupLocation or destinationGeofence
    const knownRes = await fetch(`${apiOrigin}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: "Mumbai Hub",
        destination: "Delhi Hub",
        senderName: "Sender Co",
        recipientName: "Recipient Co"
      })
    });
    assert.equal(knownRes.status, 201);
    const knownShipment = (await knownRes.json()).data.shipment;
    assert.equal(knownShipment.pickupLocation, undefined);
    assert.equal(knownShipment.destinationGeofence, undefined);

    const saved = await Shipment.findById(knownShipment._id).lean();
    assert.equal(saved.pickupLocation, undefined);
    assert.equal(saved.destinationGeofence, undefined);

    // 9. Explicit manual coordinates persist with verified destination provenance
    const explicitRes = await fetch(`${apiOrigin}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        origin: "Mumbai Facility",
        destination: "Delhi Facility",
        senderName: "Sender Co",
        recipientName: "Recipient Co",
        pickupLocation: { latitude: 19.076, longitude: 72.8777 },
        destinationGeofence: { latitude: 28.6139, longitude: 77.209, radiusMeters: 600 }
      })
    });
    assert.equal(explicitRes.status, 201);
    const explicitShipment = (await explicitRes.json()).data.shipment;
    assert.equal(explicitShipment.pickupLocation.source, "explicit");
    assert.deepEqual(explicitShipment.pickupLocation.coordinates, [72.8777, 19.076]);
    // 9b. POST /api/route-intelligence/evaluate returns deviation & progress
    const evalRes = await fetch(`${apiOrigin}/api/route-intelligence/evaluate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        geometry: {
          type: "LineString",
          coordinates: [[72.8777, 19.076], [73.8567, 18.5204]]
        },
        vehicleLocation: { latitude: 19.076, longitude: 72.8777 }
      })
    });
    assert.equal(evalRes.status, 200);
    const evalJson = await evalRes.json();
    assert.equal(evalJson.success, true);
    assert.equal(evalJson.data.status, "on_route");
    assert.equal(evalJson.data.deviated, false);

    // 9c. Multiple simultaneous vehicles: live, stale, and offline classification in /api/telemetry/vehicles
    const now = Date.now();
    await Vehicle.create([
      {
        unitCode: "SIM-LIVE-01",
        licensePlate: "MH01LV01",
        type: "van",
        capacityKg: 1000,
        homeHub: "Mumbai",
        lastLocation: { type: "Point", coordinates: [72.88, 19.08] },
        lastTelemetryAt: new Date(now - 2 * 60 * 1000)
      },
      {
        unitCode: "SIM-STALE-01",
        licensePlate: "MH01ST01",
        type: "van",
        capacityKg: 1000,
        homeHub: "Mumbai",
        lastLocation: { type: "Point", coordinates: [72.90, 19.10] },
        lastTelemetryAt: new Date(now - 30 * 60 * 1000)
      },
      {
        unitCode: "SIM-OFFLINE-01",
        licensePlate: "MH01OF01",
        type: "van",
        capacityKg: 1000,
        homeHub: "Mumbai",
        lastLocation: { type: "Point", coordinates: [72.92, 19.12] },
        lastTelemetryAt: new Date(now - 90 * 60 * 1000)
      }
    ]);
    const telRes = await fetch(`${apiOrigin}/api/telemetry/vehicles`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(telRes.status, 200);
    const telVehicles = (await telRes.json()).data.vehicles;
    const byCode = Object.fromEntries(telVehicles.map((v) => [v.unitCode, v]));
    assert.equal(byCode["SIM-LIVE-01"].connectionState, "live");
    assert.equal(byCode["SIM-LIVE-01"].isStale, false);
    assert.equal(byCode["SIM-STALE-01"].connectionState, "stale");
    assert.equal(byCode["SIM-STALE-01"].isStale, true);
    assert.equal(byCode["SIM-OFFLINE-01"].connectionState, "offline");
    assert.equal(byCode["SIM-OFFLINE-01"].isStale, true);
  } finally {
    if (prevValhallaUrl === undefined) delete process.env.VALHALLA_BASE_URL;
    else process.env.VALHALLA_BASE_URL = prevValhallaUrl;

    if (prevValhallaTimeout === undefined) delete process.env.VALHALLA_TIMEOUT_MS;
    else process.env.VALHALLA_TIMEOUT_MS = prevValhallaTimeout;

    await new Promise((resolve) => mockValhalla.close(resolve));
    await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
});
