# CargoLoop — Security, Reliability & Production Readiness Audit Report

**Branch:** `audit/security-remediation` (branched from `main` at `f4f7200`)  
**Repository:** `P-PRAKASH-01/CargoLoop`  
**Audit Scope:** Multi-pass security, reliability, and production-readiness audit covering Traccar telemetry, MongoDB geospatial geofencing, SMS/OTP delivery verification, Proof of Delivery (POD), Socket.IO realtime updates, Leaflet map rendering, storage security, and Docker deployment configuration.

---

## 1. Executive Summary

- **Total findings audited & resolved:** **21 findings** (9 first-pass + 8 second-pass + 4 third-pass hardening findings).
- **Severity distribution:** **4 × P1** (High), **17 × P2** (High reliability / Security / Accuracy), **0 × P0**, **0 × P3**.
- **Current state:** All automated backend tests (**55/55**), frontend tests (**13/13**), and the Vite production build (**111 modules**) pass on `audit/security-remediation`. Live external integrations (Dockerized Traccar container, physical Teltonika/AIS-140 GPS hardware, and live MSG91 DLT SMS delivery) remain unverified in this environment and are documented in Section 5.

---

## 2. First-Pass Findings (`F1-01` through `F1-09`)

### `F1-01` — Traccar Webhook Secret Interpolation & Startup Validation (`P1`)
- **Root Cause:** `traccar/conf/traccar.xml` contained `${TRACCAR_WEBHOOK_SECRET}`, which Docker Compose does not interpolate into mounted files, and `validateEnvironment()` did not require `TRACCAR_WEBHOOK_SECRET` in production.
- **Affected Files:** `docker-compose.yml`, `traccar/conf/traccar.xml.template`, `traccar/entrypoint.sh`, `server/src/config/env.js`, `server/test/env.test.js`.
- **Fix Implemented:** Replaced static XML with `traccar.xml.template` + startup `entrypoint.sh`; `validateEnvironment()` requires a 16+ byte non-placeholder secret in production.

### `F1-02` — Leaflet Popup Stored XSS (`P1`)
- **Root Cause:** `LiveFleetMap.jsx` passed HTML template strings with DB fields (`unitCode`, `licensePlate`, `trackingNumber`, `destination`) to `.bindPopup(...)`.
- **Affected Files:** `client/src/lib/mapPopups.js`, `client/src/components/ui/LiveFleetMap.jsx`, `client/test/mapPopups.test.js`.
- **Fix Implemented:** Built popup DOM nodes programmatically via `document.createElement` and `.textContent` in `buildPopupElement`.

### `F1-03` — Out-of-Order & Duplicate GPS Telemetry (`P2`)
- **Root Cause:** `ingestTraccarTelemetry` overwrote `Vehicle.lastLocation` unconditionally without checking `recordedAt` order or deduplicating identical `(vehicle, recordedAt)` pings.
- **Affected Files:** `server/src/controllers/telemetryController.js`, `server/src/models/VehicleTelemetry.js`, `server/src/validation/telemetry.js`, `server/test/telemetry.test.js`.
- **Fix Implemented:** Added unique `{ vehicle: 1, recordedAt: 1 }` index, future-skew rejection (>5 min), atomic conditional `Vehicle.findOneAndUpdate` (`lastTelemetryAt < recordedAt`), and `isStale: true` marking without overwriting snapshot or triggering geofences.

### `F1-04` — Production SMS Mock Fallback (`P2`)
- **Root Cause:** `sms.js` returned `{ provider: "mock", delivered: true }` in `NODE_ENV=production` when MSG91 credentials were missing.
- **Affected Files:** `server/src/utils/sms.js`, `server/src/controllers/podController.js`, `server/test/podOtp.test.js`.
- **Fix Implemented:** Production fails closed (`503 SMS_PROVIDER_UNCONFIGURED` / `502 SMS_DELIVERY_FAILED`) with a 5s `AbortSignal.timeout`; mock mode is restricted to non-production.

### `F1-05` — OTP 24-Hour Expiry, Attempt Lockout & Rate Limiting (`P2`)
- **Root Cause:** `OTP_TTL_MS` was 24 hours with no endpoint rate limits and non-atomic verification.
- **Affected Files:** `server/src/utils/otp.js`, `server/src/controllers/podController.js`, `server/src/routes/shipmentRoutes.js`, `server/test/podOtp.test.js`.
- **Fix Implemented:** Reduced `OTP_TTL_MS` to 10 minutes, added `express-rate-limit` on `/otp/send` and `/pod`, and used atomic `$inc` + `findOneAndUpdate` (`codeHash: null`) for one-time consumption.

### `F1-06` — Driver POD Authorization Scope (`P2`)
- **Root Cause:** `DriverPodPage` used `admin`/`agent` auth without documenting the agent-operated workflow or recording actor role on `ProofOfDelivery`.
- **Affected Files:** `server/src/models/ProofOfDelivery.js`, `server/src/controllers/podController.js`, `README.md`.
- **Fix Implemented:** Added `recordedByRole` on `ProofOfDelivery` and actor role logging in `activityLog` & `AuditLog`.

### `F1-07` — Geofence Accuracy & `2dsphere` Documentation Honesty (`P2`)
- **Root Cause:** `geofence.js` uses app-side Haversine while `2dsphere` indexes exist on `Vehicle`/`Shipment`; lacked GPS accuracy filtering.
- **Affected Files:** `server/src/utils/geofence.js`, `server/test/geofence.test.js`.
- **Fix Implemented:** Added `accuracyMeters > radiusMeters` guard to skip low-accuracy pings and documented Haversine vs `2dsphere` roles accurately.

### `F1-08` — Actual GPS vs Estimated Corridor Position (`P2`)
- **Root Cause:** `LiveFleetMap` did not distinguish stale GPS (>15m) from live GPS, and `RouteMap` did not explicitly label corridor positions as milestone estimates.
- **Affected Files:** `server/src/controllers/telemetryController.js`, `client/src/components/ui/LiveFleetMap.jsx`, `client/src/components/ui/RouteMap.jsx`, `client/src/pages/LiveOperationsPage.jsx`.
- **Fix Implemented:** Added `isStale` / `positionSource` (`live_gps` vs `last_known_gps`), distinct dashed stale markers + legend, and `"Estimated Corridor Position (from milestones — not live GPS)"` label on `RouteMap`.

### `F1-09` — POD Storage Magic Bytes, Auth-Gated Retrieval & Persistence (`P2`)
- **Root Cause:** `/uploads/pod` was exposed publicly via `express.static`, `savePodPhoto` trusted `Content-Type` without checking magic bytes, and `.env.example` referenced unimplemented `POD_STORAGE_DRIVER`.
- **Affected Files:** `server/src/utils/storage.js`, `server/src/app.js`, `server/src/controllers/podController.js`, `server/src/routes/shipmentRoutes.js`, `docker-compose.yml`, `.env.example`.
- **Fix Implemented:** Removed public `express.static`, added authenticated `GET /api/shipments/:id/pod/photo` with `path.basename` containment, added JPEG/PNG/WebP magic-byte verification, added `pod_uploads` Docker volume, and aligned `.env.example` to `POD_UPLOAD_DIR`.

---

## 3. Second-Pass Findings (`F2-01` through `F2-08`)

### `F2-01` — Leaflet Tooltip Stored XSS (`P1`)
- **Root Cause:** `LiveFleetMap.jsx` still passed raw string `tooltipLabel` to `.bindTooltip(...)`, which Leaflet parses as HTML.
- **Affected Files:** `client/src/lib/mapPopups.js`, `client/src/components/ui/LiveFleetMap.jsx`, `client/test/mapPopups.test.js`.
- **Fix Implemented:** Added `buildTooltipElement` (`document.createElement("span")` + `.textContent`) and regression tests.

### `F2-02` — OTP Enforcement Gap on Geofence SMS Failure (`P2`)
- **Root Cause:** When geofence-triggered `issueShipmentOtp` failed to send SMS, `deliveryOtp.codeHash` remained unset, allowing `recordProofOfDelivery` to silently skip OTP verification.
- **Affected Files:** `server/src/models/Shipment.js`, `server/src/controllers/podController.js`, `server/src/utils/geofence.js`, `server/test/geofence.test.js`.
- **Fix Implemented:** Added `deliveryOtp.required` and `deliveryOtp.status` (`not_required`, `pending_send`, `sent`, `send_failed`, `verified`). Required OTPs with `send_failed`/`pending_send` or missing `codeHash` reject POD with `409 OTP_DELIVERY_PENDING`.

### `F2-03` — Transactional Consistency for POD, OTP & Shipment Updates (`P2`)
- **Root Cause:** POD creation, OTP consumption, and `Shipment` status updates ran as separate sequential writes.
- **Affected Files:** `server/src/utils/transaction.js`, `server/src/controllers/podController.js`.
- **Fix Implemented:** Wrapped OTP claim, `ProofOfDelivery.create`, and `shipment.save` in a transaction helper.

### `F2-04` — `sed` Delimiter & Backslash Fragility in Traccar Entrypoint (`P2`)
- **Root Cause:** `sed "s|...|...|g"` breaks if `TRACCAR_WEBHOOK_SECRET` contains `|`, `\`, or `&`.
- **Affected Files:** `traccar/entrypoint.sh`.
- **Fix Implemented:** Replaced `sed` with POSIX `awk` `ENVIRON` + `index()`/`substr()` literal string substitution.

### `F2-05` — Non-Atomic OTP Resend Cooldown & Per-Recipient Quota (`P2`)
- **Root Cause:** Cooldown was checked in memory before saving `sentAt`, allowing concurrent requests to bypass cooldown.
- **Affected Files:** `server/src/controllers/podController.js`, `server/src/utils/otp.js`, `server/test/podOtp.test.js`.
- **Fix Implemented:** Enforced 60s resend cooldown via atomic `Shipment.findOneAndUpdate` and added per-recipient phone quota (`RECIPIENT_OTP_MAX_PER_WINDOW = 5` per 15 min).

### `F2-06` — Non-Recoverable `GeofenceEvent` Insert Before `Shipment` Save (`P2`)
- **Root Cause:** `GeofenceEvent.create` ran before `shipment.save()`, so partial failures blocked recovery with `11000` while `enteredAt` stayed `null`.
- **Affected Files:** `server/src/utils/geofence.js`, `server/test/geofence.test.js`.
- **Fix Implemented:** Used `GeofenceEvent.findOneAndUpdate(..., { $setOnInsert }, { upsert: true })` alongside `shipment.save()`.

### `F2-07` — Unclear Agent-Operated vs Independent Driver POD Labeling (`P2`)
- **Root Cause:** UI eyebrow `"Field Delivery"` implied a driver-authenticated portal rather than operations-agent POD.
- **Affected Files:** `client/src/pages/DriverPodPage.jsx`.
- **Fix Implemented:** Updated eyebrow and subtitle to `"Agent / Admin Delivery Console"`.

### `F2-08` — POD Photo Access Control & Volume Verification (`P2`)
- **Root Cause:** Needed regression coverage for unauthenticated photo `GET` rejection (`401`) vs authenticated retrieval (`200`).
- **Affected Files:** `server/test/podOtp.test.js`, `docker-compose.yml`.
- **Fix Implemented:** Added integration assertions for `GET /api/shipments/:id/pod/photo` and verified `pod_uploads` volume declaration.

---

## 4. Third-Pass Hardening Findings (`F3-01` through `F3-04`)

### `F3-01` — In-Memory Recipient OTP Quota (`P1`)
- **Root Cause:** `recipientWindowMap` in `server/src/utils/otp.js` was an in-memory `Map`, which does not share limits across multiple backend instances and resets on process restart.
- **Affected Files:** `server/src/models/OtpQuota.js`, `server/src/utils/otp.js`, `server/src/controllers/podController.js`, `server/scripts/migratePhase9.js`, `server/test/podOtp.test.js`.
- **Fix Implemented:** Replaced the in-memory `Map` with MongoDB `OtpQuota` atomic counters (`findOneAndUpdate` + unique `phoneKey` + TTL index on `windowExpiresAt`).

### `F3-02` — Silent Non-Transactional Fallback on Standalone MongoDB in Production (`P1`)
- **Root Cause:** `withOptionalTransaction` silently fell back to non-transactional execution on standalone MongoDB even in `NODE_ENV=production`.
- **Affected Files:** `server/src/utils/transaction.js`, `server/src/controllers/podController.js`, `server/src/utils/geofence.js`, `server/test/podOtp.test.js`.
- **Fix Implemented:** Renamed to `withAcidTransaction`, which requires a MongoDB replica set / `mongos` in `NODE_ENV=production` (`500 DATABASE_TRANSACTIONS_REQUIRED`) while permitting non-transactional fallback only in non-production dev/test.

### `F3-03` — SMS Dispatched Before Geofence Database Persistence & Durable Outbox Recovery (`P2`)
- **Root Cause:** `evaluateVehicleGeofences` originally called `issueShipmentOtp` before `GeofenceEvent` and `shipment.save()` were committed, and persist-before-dispatch alone still lacked a durable worker to recover crashes between persistence, SMS dispatch, and status update.
- **Affected Files:** `server/src/models/OtpOutboxJob.js`, `server/src/utils/otpOutboxWorker.js`, `server/src/utils/otp.js`, `server/src/utils/geofence.js`, `server/src/controllers/podController.js`, `server/src/server.js`, `server/scripts/migratePhase9.js`, `server/test/otpOutbox.test.js`.
- **Fix Implemented:** Implemented a durable transactional outbox: `GeofenceEvent`, `Shipment` transition (`pending_send`), and `OtpOutboxJob` (AES-256-GCM encrypted OTP, unique `idempotencyKey`) are persisted together inside `withAcidTransaction`. A background worker (`startOtpOutboxWorker` / `processPendingOtpJobs`) claims pending or expired-lease `processing` jobs, retries with exponential backoff up to `maxAttempts`, clears `otpEncrypted` on completion/failure, and allows valid OTP verification even if `status` is still `pending_send` after a mid-flight crash.

### `F3-04` — Audit Report Finding Count Inconsistency (`P2`)
- **Root Cause:** Previous report header claimed 17 findings while listing 10 combined sections.
- **Affected Files:** `docs/SECURITY_RELIABILITY_PRODUCTION_READINESS_AUDIT_REPORT.md`.
- **Fix Implemented:** Reconciled all **21 findings** (`F1-01`..`F1-09`, `F2-01`..`F2-08`, `F3-01`..`F3-04`) individually with matching severity counts (`4 × P1`, `17 × P2`).

---

## 5. Verification Commands & Results

| Check | Command | Result |
|---|---|---|
| Backend Unit & Integration Suite | `npm test --prefix server` | **55 / 55 passed** (`0` failed, `0` skipped) |
| Frontend Unit & XSS Suite | `npm test --prefix client` | **13 / 13 passed** (`0` failed, `0` skipped) |
| Frontend Production Build | `npm run build --prefix client` | **Passed** (`111` modules transformed) |

### External Integrations Remaining Unverified
- **Traccar Docker Container & Hardware Trackers:** `docker compose up -d` and live TCP/UDP packets from physical Teltonika FMC920 / AIS-140 devices were not executed in this environment.
- **MSG91 Live SMS API:** Tested via injectable mock `fetchImpl` for success, HTTP failure, and unconfigured production failure; live DLT template delivery was not executed without production credentials.

---

## 6. Production-Readiness Assessment

- **Application Security:** **Ready with limitations** — Popup/tooltip XSS, timing-safe webhook auth, MongoDB-backed OTP quotas/cooldowns, magic-byte validation, and auth-gated POD photo retrieval are verified; deploy behind TLS/HTTPS reverse proxy.
- **Backend Reliability & Database Integrity:** **Ready** — Atomic telemetry ordering/deduplication, outbox-ordered geofence SMS, and replica-set-enforced ACID transactions in production (`DATABASE_TRANSACTIONS_REQUIRED` if standalone).
- **GPS, Geofencing & Realtime:** **Ready with limitations** — Application logic and Socket.IO auth verified; live Traccar container + hardware device test pending.
- **SMS / OTP & Driver POD:** **Ready with limitations** — Fails closed in production without MSG91 keys; agent/admin-operated POD console verified; independent driver-only login accounts are not part of the current design.
- **Deployment Readiness:** **Ready with limitations** — Local persistent `POD_UPLOAD_DIR` (`pod_uploads` volume) is suited for single-node Docker VPS deployments; multi-instance deployments should add shared object storage.
