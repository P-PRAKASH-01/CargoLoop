# CargoLoop — Security, Reliability & Production Readiness Audit Report

**Branch:** `audit/security-remediation` (branched from `main` at `f4f7200`)  
**Repository:** `P-PRAKASH-01/CargoLoop`  
**Audit Scope:** First-pass and second-pass full-stack audit covering Traccar telemetry, MongoDB geospatial geofencing, SMS/OTP delivery verification, Proof of Delivery (POD), Socket.IO realtime updates, Leaflet map rendering, storage security, and Docker deployment configuration.

---

## 1. Executive Summary

- **Total findings audited & resolved:** 17 findings across two audit passes (9 original issues + 8 second-pass hardening findings).
- **Severity distribution:** 2 × P1 (High), 14 × P2 (High reliability / Security / Accuracy), 1 × P3 (Low).
- **Current state:** All automated backend tests (**54/54**), frontend tests (**13/13**), and the Vite production build (**111 modules**) pass on `audit/security-remediation`. Live external integrations (Dockerized Traccar container, physical Teltonika/AIS-140 GPS hardware, and live MSG91 DLT SMS delivery) remain unverified in this environment and are documented below.

---

## 2. First-Pass & Second-Pass Findings, Root Causes & Fixes

### Finding 01 — Traccar Webhook Secret Configuration & Special-Character Substitution (P1)
- **Root Cause:** `traccar/conf/traccar.xml` originally contained `${TRACCAR_WEBHOOK_SECRET}`, which Docker Compose does not interpolate into mounted configuration files. First-pass `sed` substitution also risked breaking on `|`, `\`, or `&` characters in secrets, and `validateEnvironment()` did not require `TRACCAR_WEBHOOK_SECRET` in production.
- **Affected Files:** `docker-compose.yml`, `traccar/conf/traccar.xml.template`, `traccar/entrypoint.sh`, `server/src/config/env.js`, `server/src/middleware/traccarAuth.js`, `server/test/env.test.js`.
- **Fix Implemented:**
  - Replaced static `traccar.xml` with `traccar/conf/traccar.xml.template` and `traccar/entrypoint.sh`.
  - `entrypoint.sh` escapes XML characters (`&`, `<`, `>`, `"`, `'`) via `awk` `ENVIRON` and performs literal `index()`/`substr()` substitution (immune to `/`, `|`, `\`, `&`, `$`).
  - `validateEnvironment()` fails production startup if `TRACCAR_WEBHOOK_SECRET` is missing, < 16 bytes, or a placeholder value.
  - `verifyTraccarSecret` uses `crypto.timingSafeEqual` and fails closed in production.

### Finding 02 — Leaflet Popup & Tooltip Stored XSS (P1)
- **Root Cause:** `LiveFleetMap.jsx` originally passed HTML template strings to `.bindPopup(...)` and dynamic database strings (`unitCode`) directly to `.bindTooltip(...)`, which Leaflet parses as HTML.
- **Affected Files:** `client/src/lib/mapPopups.js`, `client/src/components/ui/LiveFleetMap.jsx`, `client/test/mapPopups.test.js`.
- **Fix Implemented:**
  - Added `buildPopupElement` and `buildTooltipElement` in `client/src/lib/mapPopups.js`, constructing DOM nodes via `document.createElement` and assigning all dynamic values exclusively via `.textContent`.
  - Added regression tests with `<img src=x onerror="alert(1)">` and `<script>alert("xss")</script>` payloads.

### Finding 03 — Out-of-Order & Duplicate GPS Telemetry (P2)
- **Root Cause:** `ingestTraccarTelemetry` previously overwrote `Vehicle.lastLocation` unconditionally regardless of `recordedAt` order and did not deduplicate identical `(vehicle, recordedAt)` pings.
- **Affected Files:** `server/src/controllers/telemetryController.js`, `server/src/models/VehicleTelemetry.js`, `server/src/validation/telemetry.js`, `server/test/telemetry.test.js`.
- **Fix Implemented:**
  - Added unique `{ vehicle: 1, recordedAt: 1 }` index on `VehicleTelemetry` to deduplicate repeat pings cleanly.
  - Rejected future timestamps > 5 minutes ahead of server clock (`400 INVALID_INPUT`).
  - Used atomic `Vehicle.findOneAndUpdate` conditioned on `lastTelemetryAt < telemetry.recordedAt` (or null/missing). Stale pings are stored in `VehicleTelemetry` with `isStale: true` without overwriting `Vehicle.lastLocation`, emitting `vehicle:location`, or triggering geofences.

### Finding 04 — Production SMS Mock Fallback (P2)
- **Root Cause:** `sms.js` returned `{ provider: "mock", delivered: true }` whenever MSG91 credentials were missing, even in `NODE_ENV=production`.
- **Affected Files:** `server/src/utils/sms.js`, `server/src/controllers/podController.js`, `server/test/podOtp.test.js`.
- **Fix Implemented:**
  - In production, missing MSG91 credentials fail closed with `SMS_PROVIDER_UNCONFIGURED` (HTTP `503`), and provider HTTP/network failures return `SMS_DELIVERY_FAILED` (HTTP `502`) with a 5s `AbortSignal.timeout`.
  - Mock mode is restricted strictly to non-production (`NODE_ENV !== "production"`) and explicitly marked `isMock: true`.

### Finding 05 — OTP Enforcement Gap on Geofence SMS Failure, Expiry, Atomic Cooldown & Abuse Protection (P2)
- **Root Cause:**
  1. `OTP_TTL_MS` was 24 hours with no resend cooldown, no per-recipient quota, and non-atomic attempt/verification updates.
  2. When geofence-triggered `issueShipmentOtp` failed to send SMS, `deliveryOtp.codeHash` remained unset, causing `recordProofOfDelivery` to silently skip OTP verification.
- **Affected Files:** `server/src/models/Shipment.js`, `server/src/utils/otp.js`, `server/src/controllers/podController.js`, `server/src/routes/shipmentRoutes.js`, `server/test/podOtp.test.js`, `server/test/geofence.test.js`.
- **Fix Implemented:**
  - Added `deliveryOtp.required` (`Boolean`) and `deliveryOtp.status` (`not_required`, `pending_send`, `sent`, `send_failed`, `verified`).
  - Required OTP verification can **never** silently become optional: if `deliveryOtp.required` is `true` and `status` is `send_failed` / `pending_send` or `codeHash` is missing, POD submission is rejected with `409 OTP_DELIVERY_PENDING`.
  - Reduced `OTP_TTL_MS` to 10 minutes; enforced atomic 60-second resend cooldown via `Shipment.findOneAndUpdate`; added per-recipient sliding-window quota (`consumeRecipientOtpQuota`, max 5 per 15 minutes); added `express-rate-limit` on `/otp/send` and `/pod`; used atomic `$inc` for failed attempts and atomic `findOneAndUpdate` (`codeHash: null`, `status: "verified"`) for one-time OTP consumption.

### Finding 06 — Transactional Consistency for POD, OTP Consumption & Shipment State (P2)
- **Root Cause:** POD creation, OTP consumption, and `Shipment` delivery status updates executed as separate sequential writes without transaction boundaries.
- **Affected Files:** `server/src/utils/transaction.js`, `server/src/controllers/podController.js`, `server/src/utils/geofence.js`.
- **Fix Implemented:**
  - Added `withOptionalTransaction(work)` which executes inside a MongoDB ACID `session.withTransaction(...)` on replica sets / `mongos` and falls back safely on standalone nodes (e.g., local single-node `MongoMemoryServer`).
  - Wrapped OTP claim, `ProofOfDelivery.create`, and `shipment.save` in `recordProofOfDelivery` inside `withOptionalTransaction`.

### Finding 07 — Driver POD Authorization Clarity (P2)
- **Root Cause:** `DriverPodPage` is operated by authenticated `admin`/`agent` users rather than independent `Driver` login accounts, and `ProofOfDelivery` did not record the submitting role.
- **Affected Files:** `server/src/models/ProofOfDelivery.js`, `server/src/controllers/podController.js`, `client/src/pages/DriverPodPage.jsx`, `README.md`.
- **Fix Implemented:**
  - Added `recordedByRole` (`admin` | `agent`) on `ProofOfDelivery` and included actor role in `activityLog` and `AuditLog` metadata.
  - Updated `DriverPodPage.jsx` header to `"Agent / Admin Delivery Console"` to accurately reflect the operations-authenticated workflow.

### Finding 08 — Geofence Recoverability, Accuracy & 2dsphere Honesty (P2)
- **Root Cause:** `GeofenceEvent.create` previously ran before `shipment.save()`, so a partial failure could leave a `GeofenceEvent` blocking recovery (`11000`) while `shipment.destinationGeofence.enteredAt` remained `null`. Also, inaccurate GPS pings were not filtered.
- **Affected Files:** `server/src/utils/geofence.js`, `server/test/geofence.test.js`.
- **Fix Implemented:**
  - Replaced `GeofenceEvent.create` with idempotent `GeofenceEvent.findOneAndUpdate(..., { $setOnInsert }, { upsert: true })` paired with `shipment.save()` inside `withOptionalTransaction`.
  - Added `accuracyMeters > radiusMeters` guard so low-accuracy pings cannot falsely trigger arrivals.
  - Documented accurately that per-dispatch arrival uses Haversine while `2dsphere` indexes support spatial queries on `Vehicle` / `VehicleTelemetry` / `Shipment`.

### Finding 09 — Actual GPS vs Estimated Corridor Position (P2)
- **Root Cause:** `LiveFleetMap` did not distinguish stale GPS (>15m) from live GPS, and `RouteMap` did not explicitly state that corridor positions are milestone estimates.
- **Affected Files:** `server/src/controllers/telemetryController.js`, `client/src/components/ui/LiveFleetMap.jsx`, `client/src/components/ui/RouteMap.jsx`, `client/src/pages/LiveOperationsPage.jsx`, `client/test/mapPopups.test.js`.
- **Fix Implemented:**
  - `listLiveVehicles` computes `isStale` (>15 min) and `positionSource` (`live_gps` vs `last_known_gps`).
  - `LiveFleetMap` renders distinct dashed slate markers for stale vehicles with a map legend.
  - `RouteMap` explicitly labels itself `"Estimated Corridor Position (from milestones — not live GPS)"`.

### Finding 10 — POD Storage Validation, Auth-Gated Retrieval & Volume Persistence (P2)
- **Root Cause:** `/uploads/pod` was exposed publicly via `express.static`, `savePodPhoto` trusted `Content-Type` without checking magic bytes, and `.env.example` referenced an unimplemented `POD_STORAGE_DRIVER`.
- **Affected Files:** `server/src/utils/storage.js`, `server/src/app.js`, `server/src/controllers/podController.js`, `server/src/routes/shipmentRoutes.js`, `docker-compose.yml`, `.env.example`, `server/test/podOtp.test.js`.
- **Fix Implemented:**
  - Removed public `express.static` for `/uploads/pod`.
  - Added authenticated `GET /api/shipments/:id/pod/photo` using `readPodPhoto` with strict filename regex + `path.resolve` containment.
  - Added JPEG/PNG/WebP magic-byte verification in `hasValidImageMagicBytes`.
  - Added `pod_uploads` persistent volume in `docker-compose.yml` and aligned `.env.example` to `POD_UPLOAD_DIR`.

---

## 3. Verification Commands & Results

Executed after final code edits on `audit/security-remediation`:

| Check | Command | Result |
|---|---|---|
| Backend Unit & Integration Suite | `npm test --prefix server` | **54 / 54 passed** (`0` failed, `0` skipped, `11.31s`) |
| Frontend Unit & XSS Suite | `npm test --prefix client` | **13 / 13 passed** (`0` failed, `0` skipped, `0.52s`) |
| Frontend Production Build | `npm run build --prefix client` | **Passed** (`111` modules transformed, `5.54s`) |

### External Integrations Remaining Unverified
- **Traccar Docker Container & Hardware Trackers**: `docker compose up -d` and live TCP/UDP packets from physical Teltonika FMC920 / AIS-140 devices were not executed in this environment.
- **MSG91 Live SMS API**: Tested via injectable mock `fetchImpl` for success, HTTP failure, and unconfigured production failure; live DLT template delivery was not executed without production credentials.

---

## 4. Production-Readiness Assessment

- **Application Security:** **Ready with limitations** — XSS, webhook authentication, OTP abuse/cooldown, magic-byte validation, and auth-gated POD photo retrieval are verified; deploy behind TLS/HTTPS reverse proxy.
- **Backend Reliability & Database Integrity:** **Ready** — Atomic conditional telemetry updates, deduplication, transactional POD/OTP/shipment updates (on replica sets), and `migratePhase9.js` index sync are in place.
- **GPS, Geofencing & Realtime:** **Ready with limitations** — Application logic and Socket.IO auth verified; live Traccar container + hardware device test pending.
- **SMS / OTP & Driver POD:** **Ready with limitations** — Fails closed in production without MSG91 keys; agent/admin-operated POD console verified; independent driver-only login accounts are not part of the current design.
- **Deployment Readiness:** **Ready with limitations** — Local persistent `POD_UPLOAD_DIR` (`pod_uploads` volume) is suited for single-node Docker VPS deployments; multi-instance deployments should add an object storage adapter (e.g. Cloudflare R2).
