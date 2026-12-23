# CargoLoop — Route Intelligence Phase 1: Architecture Discovery & Implementation Plan

> **Status:** Architecture Discovery & Plan (awaiting approval before implementation; no code changes have been made yet).

---

## 1. Existing Architecture Findings

### Backend Core, Authentication, & API Conventions
- **App wiring & middleware** (`server/src/app.js`): Configures `helmet()`, `requestObservability`, `cors` (restricted to `CLIENT_URL`), `express.json({ limit: "1mb" })`, `/api/health`, domain routes under `/api/*`, `notFound`, and `errorHandler`.
- **Environment validation** (`server/src/config/env.js`): Loads `.env` from root/server and validates `MONGODB_URI`, `JWT_SECRET`, `PORT`, `CLIENT_URL`, `TRUST_PROXY`, and `TRACCAR_WEBHOOK_SECRET` (in production).
- **Authentication & RBAC** (`server/src/middleware/auth.js`): Provides `authenticate` (reads `cargoloop_session` HTTP-only cookie or `Authorization: Bearer <token>`, verifies HS256 JWT with `issuer: "cargoloop"` and `sessionVersion`) and `authorize(...roles)` (`"admin"`, `"agent"`).
- **Response & error envelopes**:
  - Success responses use `{ success: true, data: { ... } }` (e.g., `server/src/controllers/shipmentController.js`, `server/src/controllers/telemetryController.js`).
  - Errors use `httpError(status, code, message)` from `server/src/utils/httpError.js` formatted by `server/src/middleware/errorHandler.js` as `{ success: false, error: { code, message } }`.
- **Rate limiting** (`server/src/routes/shipmentRoutes.js`): Uses `express-rate-limit` returning `429` with `{ success: false, error: { code: "RATE_LIMITED", message } }`.

### Existing Maps, Routing, & Telemetry Flow
- **Traccar GPS ingestion** (`server/src/routes/telemetryRoutes.js`): Exposes `POST /api/telemetry/traccar` (protected by `verifyTraccarSecret` in `server/src/middleware/traccarAuth.js`), `GET /api/telemetry/vehicles`, `GET /api/telemetry/vehicles/:id/history`, and `GET /api/telemetry/geofences/events` (protected by `authenticate`).
- **Real-time updates & geofencing** (`server/src/controllers/telemetryController.js`): Deduplicates pings in `VehicleTelemetry`, updates `Vehicle.lastLocation` only when newer, emits `vehicle:location` via `server/src/realtime/socket.js`, and evaluates destination geofences via `server/src/utils/geofence.js` (emitting `geofence:entered`).
- **Hub coordinate fallback** (`server/src/utils/hubCoordinates.js`): Resolves known city/hub strings (`KNOWN_HUBS`) to `{ lat, lng, exact: true }` or deterministically hashes unknown strings (`exact: false`). `server/src/controllers/shipmentController.js` uses this on creation to auto-populate `destinationGeofence` when `exact === true`.
- **Frontend maps**:
  - `client/src/components/ui/LiveFleetMap.jsx`: Renders a **Leaflet** (`leaflet` `^1.9.4`) OpenStreetMap view with destination geofence circles, live/stale vehicle markers, and click-to-load historical GPS breadcrumb polylines (`/telemetry/vehicles/:id/history`). Popup DOM nodes are built safely via `textContent` in `client/src/lib/mapPopups.js`.
  - `client/src/components/ui/RouteMap.jsx`: Renders a schematic **SVG** bezier corridor view fed by `GET /api/fleet/map` (`server/src/controllers/fleetController.js`), showing milestone-derived progress rather than road geometry.
  - `client/src/pages/LiveOperationsPage.jsx`: Hosts both `LiveFleetMap` and `RouteMap` with Socket.IO live updates.
  - `client/src/pages/ShipmentDetailPage.jsx`: Currently has **no map**—it displays shipment metadata, `ShipmentStepper`, milestone history, and POD.

### Existing Test Architecture
- **Runner**: Node built-in test runner (`node --test`) in both `server/package.json` and `client/package.json`.
- **Server test pattern**: Uses `node:test`, `node:assert/strict`, `MongoMemoryServer`, and `http.createServer(app)` on an ephemeral port with `fetch` (see `server/test/telemetry.test.js`).

---

## 2. Relevant Models & Fields Available for Integration

| Model | File | Relevant Fields | Notes / Gaps |
| :--- | :--- | :--- | :--- |
| **Shipment** | `server/src/models/Shipment.js` | `origin` (String), `destination` (String), `dispatch` (ObjectId ref), `weightKg` (Number), `serviceLevel` (`standard` \| `express` \| `priority`), `destinationGeofence.center.coordinates` (`[lng, lat]`), `destinationGeofence.radiusMeters` | **Gap**: No explicit pickup/origin coordinates field; only `origin` text (resolvable via `hubCoordinates.js` or explicit request coordinates). |
| **Vehicle** | `server/src/models/Vehicle.js` | `unitCode`, `type` (`van` \| `box_truck` \| `semi_trailer` \| `reefer`), `capacityKg` (Number), `status`, `homeHub`, `gpsDeviceId`, `lastLocation.coordinates` (`[lng, lat]`), `lastSpeedKmh`, `lastHeading`, `ignition`, `lastTelemetryAt` | `type` and `capacityKg` map cleanly to routing vehicle profiles; `lastLocation` provides live GPS position. |
| **Dispatch** | `server/src/models/Dispatch.js` | `dispatchCode`, `vehicle` (ObjectId ref), `driver` (ObjectId ref), `shipments` ([ObjectId]), `routeLabel`, `status` | Links a `Shipment` to its assigned `Vehicle` (and thus live GPS telemetry). |
| **VehicleTelemetry** | `server/src/models/VehicleTelemetry.js` | `vehicle`, `location.coordinates` (`[lng, lat]`), `speedKmh`, `heading`, `recordedAt`, `isStale` | 30-day TTL historical GPS breadcrumbs. |

---

## 3. Proposed Module Architecture (`server/src/modules/route-intelligence/`)

An independent, stateless-first Phase 1 module that does not alter existing Shipment/Vehicle schemas or workflows:

```text
server/src/modules/route-intelligence/
├── index.js                        # Public module exports (router, service, error/config helpers)
├── routeIntelligence.routes.js     # Express router: authenticate, authorize("admin", "agent"), rate limiter, POST /preview
├── routeIntelligence.controller.js # HTTP request/response handling following CargoLoop { success, data } envelope
├── routeIntelligence.validation.js # Strict coordinate, vehicle profile, and option validation (throws httpError 400)
├── routeIntelligence.service.js    # Orchestrates profile mapping, provider call, normalization, and safe fallback/errors
├── providers/
│   ├── routingProvider.js          # Provider adapter interface/contract + factory (selects Valhalla by config)
│   └── valhalla.adapter.js         # Valhalla HTTP client (bounded AbortController timeout, costing mapping, response parser)
└── utils/
    └── polyline.js                 # Pure-JS Valhalla polyline6 decoder -> GeoJSON LineString [lng, lat]
```

### Key Responsibilities
- **Valhalla Provider Adapter** (`valhalla.adapter.js`):
  - Reads `VALHALLA_BASE_URL` and optional `VALHALLA_API_KEY` / `VALHALLA_TIMEOUT_MS` from environment config (never hardcoded, never exposed to client).
  - Calls Valhalla `POST /route` with `locations: [{ lat, lon }, { lat, lon }]`, `costing` (`auto` for `van`, `truck` for `box_truck` / `semi_trailer` / `reefer`, with optional `costing_options.truck` derived from `weightKg` / vehicle profile), `alternates` (when requested, capped at `2`), and `units: "kilometers"`.
  - Enforces a bounded timeout (default `5000ms`, configurable) via `AbortController`.
  - Maps network/timeout/5xx/4xx provider errors into safe, structured `httpError` responses (`504 PROVIDER_TIMEOUT`, `502 PROVIDER_UNAVAILABLE`, `422 ROUTE_NOT_FOUND`, `503 ROUTING_NOT_CONFIGURED`) without leaking upstream URLs, credentials, or raw stack traces.
- **Geometry Normalization** (`polyline.js` + `routeIntelligence.service.js`):
  - Decodes Valhalla's precision-6 encoded polyline (`trip.legs[].shape`) into standard GeoJSON `LineString` coordinates (`[lng, lat][]`) and computes a unified summary (`distanceMeters`, `distanceKm`, `durationSeconds`, `bounds`).
  - Normalizes primary route and any `alternates` into an identical shape so frontend consumers handle single or multiple routes uniformly.

---

## 4. API Request and Response Contracts

### `POST /api/route-intelligence/preview`

- **Auth**: `authenticate` + `authorize("admin", "agent")` (matches operational endpoints; never exposes provider config/credentials).
- **Rate Limiting**: Dedicated `express-rate-limit` middleware (matching `server/src/routes/shipmentRoutes.js`).

#### Request Body
```json
{
  "origin": { "latitude": 19.076, "longitude": 72.8777 },
  "destination": { "latitude": 28.6139, "longitude": 77.209 },
  "vehicleProfile": {
    "vehicleId": "optional-mongo-object-id",
    "type": "box_truck",
    "weightKg": 8500
  },
  "includeAlternatives": true
}
```
- **Validation rules**:
  - `origin` and `destination`: required objects with finite `latitude` (`[-90, 90]`) and `longitude` (`[-180, 180]`), rejecting identical/zero-length or non-numeric inputs and unknown top-level fields.
  - `vehicleProfile`: optional. `type` must be one of `van`, `box_truck`, `semi_trailer`, `reefer` (matching `Vehicle.type` enum). `weightKg` optional (`0`–`100000`). If `vehicleId` is provided, validate ObjectId and optionally enrich `type`/`capacityKg` from `Vehicle` (without duplicating data).
  - `includeAlternatives`: optional boolean (default `true`, capped at max 2 alternatives).

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "provider": {
      "name": "valhalla",
      "status": "ok",
      "costing": "truck"
    },
    "primaryRoute": {
      "id": "primary",
      "distanceMeters": 1415200,
      "distanceKm": 1415.2,
      "durationSeconds": 82440,
      "geometry": {
        "type": "LineString",
        "coordinates": [[72.8777, 19.076], [72.8812, 19.0801]]
      },
      "bounds": {
        "minLat": 19.076,
        "minLng": 72.8777,
        "maxLat": 28.6139,
        "maxLng": 77.209
      }
    },
    "alternatives": [
      {
        "id": "alt-1",
        "distanceMeters": 1468000,
        "distanceKm": 1468.0,
        "durationSeconds": 86100,
        "geometry": {
          "type": "LineString",
          "coordinates": [[72.8777, 19.076], [72.8901, 19.0912]]
        },
        "bounds": {
          "minLat": 19.076,
          "minLng": 72.8777,
          "maxLat": 28.6139,
          "maxLng": 77.209
        }
      }
    ]
  }
}
```

#### Error Responses (CargoLoop standard `{ success: false, error: { code, message } }`)
- `400 INVALID_INPUT` — Invalid/missing coordinates, unsupported fields, invalid `vehicleProfile`.
- `401 UNAUTHENTICATED` / `403 FORBIDDEN` — Missing/invalid session or unauthorized role.
- `422 ROUTE_NOT_FOUND` — Valhalla could not find a drivable route between coordinates.
- `502 PROVIDER_UNAVAILABLE` / `504 PROVIDER_TIMEOUT` — Valhalla unreachable, returned error, or exceeded timeout.
- `503 ROUTING_NOT_CONFIGURED` — `VALHALLA_BASE_URL` not configured.

---

## 5. Required Frontend Integration Points

1. **API client helper** (`client/src/lib/routeIntelligence.js`):
   - Calls `apiRequest("/route-intelligence/preview", { method: "POST", body, signal })` using existing session cookie auth and `AbortController` cancellation.
2. **Shipment Route Map Component** (`client/src/components/ui/ShipmentRouteMap.jsx`):
   - Built with **Leaflet** (consistent with `LiveFleetMap.jsx`) and safe `textContent` popups via `client/src/lib/mapPopups.js`.
   - **Visually distinct layers & legend**:
     - **Planned route** (primary): solid indigo/blue polyline; **Alternative routes**: dashed slate polylines (clickable to inspect distance/duration).
     - **Pickup location**: distinct green/teal origin marker (`Pickup: <origin>`).
     - **Delivery destination**: distinct orange/red destination marker + existing `destinationGeofence` circle (`Delivery: <destination>`).
     - **Live GPS vehicle position**: existing live/stale vehicle marker + historical breadcrumb trail (preserved untouched from Traccar/Socket.IO flow).
3. **Shipment Detail Page** (`client/src/pages/ShipmentDetailPage.jsx`):
   - Add a **Route Preview & Live Tracking** card below `ShipmentStepper`.
   - Resolves pickup coordinates and delivery coordinates (`shipment.destinationGeofence.center.coordinates`), fetches `POST /api/route-intelligence/preview`, and subscribes to `connectTelemetrySocket` (`vehicle:location`) if `shipment.dispatch` has an assigned vehicle.
   - Gracefully degrades (shows pickup/destination markers or an informative banner) if route preview fails or Valhalla is offline, without blocking shipment details, milestones, or POD.
4. **Live Operations Page** (`client/src/pages/LiveOperationsPage.jsx`):
   - Keep `LiveFleetMap` and `RouteMap` intact. Optionally allow selecting an active shipment in `LiveFleetMap` to overlay its planned route polyline alongside the live GPS vehicle marker and breadcrumbs.

---

## 6. Dependencies & External Infrastructure Requirements

- **Valhalla Routing Engine**:
  - Must be a configurable self-hosted or private managed Valhalla instance (e.g., `ghcr.io/gis-ops/docker-valhalla/valhalla` in `docker-compose.yml` for local/staging, or a private internal URL in production).
  - **No public demo server** (`valhalla1.openstreetmap.de`) may be used as a production dependency.
- **Environment Variables** (validated in `server/src/config/env.js` and documented in `.env.example`):
  - `VALHALLA_BASE_URL` (optional in dev/test; validated as `http:`/`https:` URL when set).
  - `VALHALLA_API_KEY` (optional, sent server-side only if configured).
  - `VALHALLA_TIMEOUT_MS` (optional, bounded e.g. `1000`–`15000`, default `5000`).
- **NPM Packages**:
  - **Zero new runtime npm dependencies required**: Node 20+ provides native `fetch` and `AbortController`; Valhalla's polyline6 decoder is pure JS; Leaflet is already installed in `client/package.json`.

---

## 7. Risks & Unresolved Questions

1. **Missing Pickup Coordinates on `Shipment` Model**:
   - Currently `Shipment` stores `origin` as a free-text string and only `destinationGeofence` has GeoJSON coordinates. For shipments whose `origin` is not in `KNOWN_HUBS`, neither backend nor frontend has exact pickup `[lng, lat]`.
   - *Question*: For Phase 1, should `ShipmentDetailPage` only auto-preview routes when both origin & destination resolve to coordinates (and allow manual coordinate/pin input in the preview UI), or should we also add an optional `originCoordinates` field to `Shipment` in a later phase?
2. **Valhalla Regional Map Tiles (`.osm.pbf`)**:
   - Existing `KNOWN_HUBS` in `server/src/utils/hubCoordinates.js` span both **US** and **India** cities. A local Valhalla Docker container needs `.osm.pbf` extracts covering the target test/demo region.
   - *Question*: Which geographic region should the local `docker-compose.yml` Valhalla service target for Phase 1 testing?
3. **Vehicle Costing & Weight/Dimension Mapping**:
   - Valhalla `truck` costing supports `weight` (metric tons), `height`, `width`, `length`. `Vehicle` currently stores `type` and `capacityKg` (and `Shipment` has `weightKg`), not physical dimensions.
   - *Approach*: Map `van` -> `auto` and `box_truck`/`semi_trailer`/`reefer` -> `truck` with conservative default truck dimensions and optional `weight` in metric tons when `weightKg` is provided.
4. **Public Tracking Page (`client/src/pages/TrackShipmentPage.jsx`)**:
   - `POST /api/route-intelligence/preview` requires authentication (`admin` or `agent`). Keeping route preview strictly on authenticated operator pages (`ShipmentDetailPage`, `LiveOperationsPage`) in Phase 1 protects routing capacity from unauthenticated abuse.

---

## 8. Step-by-Step Implementation Plan

1. **Environment & Config**:
   - Add `VALHALLA_BASE_URL`, `VALHALLA_API_KEY`, and `VALHALLA_TIMEOUT_MS` parsing/validation to `server/src/config/env.js` and document in `.env.example`.
   - Optionally add a `valhalla` service profile to `docker-compose.yml` for local development.
2. **Backend Module (`server/src/modules/route-intelligence/`)**:
   - Implement `utils/polyline.js` (polyline6 decoder + bounds calculator).
   - Implement `providers/valhalla.adapter.js` (HTTP call via `fetch` + `AbortController`, costing mapping, error translation).
   - Implement `providers/routingProvider.js` (adapter factory).
   - Implement `routeIntelligence.validation.js` (coordinate, vehicle profile, and option validation).
   - Implement `routeIntelligence.service.js` (orchestration, optional `Vehicle` lookup when `vehicleId` is passed, normalization).
   - Implement `routeIntelligence.controller.js` and `routeIntelligence.routes.js` (auth, rate limit, `POST /preview`).
   - Mount `/api/route-intelligence` in `server/src/app.js`.
3. **Backend Automated Tests**:
   - Add `server/test/routeIntelligence.test.js` using `node:test`, `MongoMemoryServer`, and a local mock HTTP server simulating Valhalla responses, timeouts, and 5xx/422 errors.
4. **Frontend Integration**:
   - Add `client/src/lib/routeIntelligence.js` (API call helper + hub coordinate resolution helper).
   - Build `client/src/components/ui/ShipmentRouteMap.jsx` with distinct layers for Planned Route, Alternatives, Pickup, Delivery/Geofence, and Live GPS Vehicle.
   - Integrate `ShipmentRouteMap` into `client/src/pages/ShipmentDetailPage.jsx` (and optionally overlay selected shipment route in `client/src/components/ui/LiveFleetMap.jsx`).
   - Add client unit tests for geometry/layer helpers and API request formatting.
5. **Verification**:
   - Run `npm test` (both server and client workspaces) and `npm run build` to verify zero regressions.

---

## 9. Test & Acceptance Criteria

### Automated Tests (`server/test/routeIntelligence.test.js` + `client/test/`)
- **Authorization**: Unauthenticated requests to `POST /api/route-intelligence/preview` return `401 UNAUTHENTICATED`; authenticated `admin` and `agent` users are permitted; disallowed roles return `403 FORBIDDEN`.
- **Input Validation**: Missing/out-of-range coordinates (`lat > 90`, `lng < -180`, `NaN`), identical origin/destination, unknown fields, and invalid `vehicleProfile.type` return `400 INVALID_INPUT`.
- **Successful Route Preview**: Mocked Valhalla response returns `200` with normalized `primaryRoute` (`GeoJSON LineString`, `distanceMeters`, `distanceKm`, `durationSeconds`, `bounds`), `alternatives` array, and `provider.status === "ok"`.
- **Provider Failures & Timeouts**:
  - Slow/hanging Valhalla server triggers `AbortController` timeout -> `504 PROVIDER_TIMEOUT`.
  - Unreachable or 500 Valhalla response -> `502 PROVIDER_UNAVAILABLE` (no internal URLs/keys leaked).
  - Valhalla no-route response (e.g., 400/404 `No path could be found`) -> `422 ROUTE_NOT_FOUND`.
  - Unconfigured `VALHALLA_BASE_URL` -> `503 ROUTING_NOT_CONFIGURED`.
- **Regression**: All existing `server/test/*.test.js` and `client/test/*.test.js` suites continue to pass.

### Functional & UI Acceptance Criteria
- Existing Traccar GPS telemetry, Socket.IO `vehicle:location`, geofencing, `LiveFleetMap`, and `RouteMap` continue working unchanged.
- On `ShipmentDetailPage`, the map clearly distinguishes **Planned route** (and alternatives), **Pickup location**, **Delivery destination** (+ geofence), and **Live GPS vehicle position** (when dispatched).
- No Valhalla URLs, API keys, or credentials appear anywhere in `client/` source or network responses.
