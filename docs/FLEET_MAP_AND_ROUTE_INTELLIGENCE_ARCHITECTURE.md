# CargoLoop Fleet Map & Road Route Intelligence Architecture

## 1. Architecture Audit Summary

- **Traccar Telemetry**: `POST /api/telemetry/traccar` (`server/src/controllers/telemetryController.js`) ingests GPS pings with `VehicleTelemetry` deduplication (`{ vehicle, recordedAt }` unique index), out-of-order protection (`lastTelemetryAt < recordedAt`), Socket.IO `vehicle:location` broadcasts, and transactional geofencing (`server/src/utils/geofence.js`).
- **Route Intelligence Module**: `server/src/modules/route-intelligence/` provides `POST /api/route-intelligence/preview` (Valhalla road-network routing + polyline6 decoding + GeoJSON `LineString` normalization) and `POST /api/route-intelligence/evaluate` (route deviation & GPS-based progress evaluation).
- **Coordinate Provenance**: `Shipment.pickupLocation` and `Shipment.destinationGeofence` enforce strict numeric coordinate validation and `source` provenance (`"explicit"` | `"verified_facility"` | `"city_centroid_fallback"`). City-centre fallback coordinates from `hubCoordinates.js` are never marked as verified or used for road routing.

## 2. Independent Visualization Layers (`LiveFleetMap.jsx` & `ShipmentRouteMap.jsx`)

1. **Planned Route & Alternatives**: Solid indigo (`#4f46e5`) and dashed slate (`#64748b`) polylines rendered strictly from validated GeoJSON `LineString` responses from Valhalla. **No straight-line fallback** is ever drawn when routing fails or is unavailable.
2. **Actual GPS Breadcrumb History**: Sky-blue (`#0ea5e9`) polyline loaded from `GET /api/telemetry/vehicles/:id/history`, kept strictly separate from planned routes.
3. **Current Vehicle Position**: Classified into **Live** (<= 15m, orange), **Stale** (> 15m and <= 60m, dashed slate), and **Offline** (> 60m or missing/invalid telemetry, muted gray).
4. **Source & Destination Markers**: Verified pickup marker, destination marker, and destination geofence circle.
5. **Route Deviation Indicator**: Red dashed connector from an off-route vehicle to its nearest point on the planned route, with GPS accuracy suppression (`uncertain_gps`) when `distanceFromRouteMeters <= thresholdMeters + accuracyMeters`.

## 3. Fleet Route-Loading Strategy (`LiveFleetMap.jsx`)

To protect Valhalla routing capacity and respect API rate limits when many shipments are active simultaneously:
- `selectShipmentsForRouteLoading` filters shipments with verified pickup and destination provenance (`hasVerifiedEndpoints`), prioritizes any shipment assigned to the currently selected vehicle, then orders by operational urgency (`delayed` → `out_for_delivery` → `in_transit` → `picked_up`) and earliest `expectedDelivery`.
- Concurrent fleet-map route previews are capped at `MAX_CONCURRENT_FLEET_ROUTES = 10`. When additional verified shipments are omitted, `LiveFleetMap` displays an explicit banner stating how many routes are shown and how many were omitted.
- Endpoint coordinate changes are tracked via `buildVerifiedShipmentsRouteKey` so coordinate updates trigger route recalculation and viewport refitting.

## 4. Environment & Deployment Requirements

- `VALHALLA_BASE_URL`: Required for road-network routing (self-hosted or private Valhalla instance with regional `.osm.pbf` map data).
- `VALHALLA_API_KEY`: Optional server-side bearer token.
- `VALHALLA_TIMEOUT_MS`: Bounded request timeout (`1000`–`30000`, default `5000`).
- `ROUTE_DEVIATION_THRESHOLD_METERS`: Optional server-side deviation threshold (`50`–`50000`, default `500`).

## 5. Known Limitations

- **Live Valhalla & Real-Device GPS Testing**: Automated tests verify Valhalla integration via a local mock HTTP server and Traccar payloads via simulated HTTP webhooks. End-to-end verification against a live Valhalla engine with `.osm.pbf` road data and physical Traccar GPS hardware is required in staging before declaring production readiness.
- **Authoritative Vehicle Physical Specs**: `Vehicle` does not yet store physical height/width/length/gross weight, so truck routes use `generic_truck` costing (`compatibilityStatus: "not_verified"`).
