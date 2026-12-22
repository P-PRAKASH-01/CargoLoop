# CargoLoop — Existing Product Audit (Upgrade Step 1)

**Date:** 2026-12-16  
**Scope:** Full-stack audit of the existing CargoLoop MERN application (`server/` and `client/`) to establish the baseline for upgrading CargoLoop into a Logistics Operations & Control Tower platform.

---

## 1. Existing Functionality Inventory

### 1.1 Backend Modules (`server/src/`)
1. **Authentication & Session Management** (`routes/authRoutes.js`, `controllers/authController.js`, `middleware/auth.js`, `models/User.js`, `validation/auth.js`):
   - Public registration (`POST /api/auth/register`) creates `"agent"` accounts only; client-supplied `role` is rejected.
   - Login (`POST /api/auth/login`) uses bcrypt (cost 12) with constant-time dummy verification on unknown emails to prevent account enumeration.
   - Sessions use HS256 JWTs (`expiresIn: "1h"`, `issuer: "cargoloop"`) stored in `HttpOnly`, `SameSite=Strict`, `path=/api` cookies (`cargoloop_session`), with `Bearer` token fallback.
   - Logout (`POST /api/auth/logout`) increments `User.sessionVersion`, invalidating all active sessions for that user.
   - Rate limiting via `express-rate-limit` (in-memory store): 5/hr on `/register`, 10/15min on `/login`.
2. **User Directory** (`routes/userRoutes.js`, `controllers/userController.js`):
   - `GET /api/users/agents` (admin-only): returns up to 250 `{ id, name, email }` records where `role === "agent"`.
3. **Shipment Management & Tracking** (`routes/shipmentRoutes.js`, `controllers/shipmentController.js`, `models/Shipment.js`, `validation/shipments.js`):
   - `GET /api/shipments`: paginated list (`limit <= 100`, offset `<= 10000`) with `status` multi-filter and `q` search (tracking prefix `CL-*` or MongoDB text search on `origin`, `destination`, `senderName`, `recipientName`).
   - `GET /api/shipments/:id`: full shipment document with populated `createdBy`, `milestones.recordedBy`, `activityLog.actor`.
   - `POST /api/shipments` (admin-only): creates shipment with auto-generated `CL-<12 hex>` tracking number, initial `"created"` milestone, and `activityLog` entry.
   - `PATCH /api/shipments/:id` (admin-only): updates `origin`, `destination`, `senderName`, `recipientName`, `expectedDelivery`.
   - `POST /api/shipments/:id/milestones` (admin or agent): appends milestone and advances `status` along a strict 7-state DAG (`created` → `picked_up`/`cancelled`; `picked_up` → `in_transit`/`delayed`; `in_transit` → `out_for_delivery`/`delayed`; `delayed` → `in_transit`/`out_for_delivery`/`delivered`; `out_for_delivery` → `delivered`/`delayed`).
4. **Exception Management** (`routes/exceptionRoutes.js`, `controllers/exceptionController.js`, `models/ShipmentException.js`, `validation/exceptions.js`):
   - `GET /api/exceptions`: paginated list with `category`, `priority`, `status`, `assignedTo` filters. Agents are scoped to `assignedTo === user._id` or `reportedBy === user._id`.
   - `POST /api/exceptions` (admin or agent): links to `Shipment`, allows agent self-assignment or admin assignment to any `"agent"`.
   - `GET /api/exceptions/:id`: full exception with populated shipment, users, `investigationNotes`, `assignmentHistory`, `statusHistory`, `activityLog`.
   - `PATCH /api/exceptions/:id/assignment` (admin-only): assigns an `"agent"`, appends `assignmentHistory` and `activityLog`.
   - `POST /api/exceptions/:id/notes` (admin or assigned agent): appends `investigationNotes` when not `resolved`/`closed`.
   - `POST /api/exceptions/:id/status` (admin or assigned agent): enforces state machine (`open` → `investigating` → `resolved` → `open`/`closed`), requires `correctiveAction` on `resolved`, updates `resolvedAt`/`closedAt`.
5. **Dashboard, Reports & CSV Export** (`routes/dashboardRoutes.js`, `routes/reportRoutes.js`, `controllers/reportController.js`, `utils/csv.js`):
   - `GET /api/dashboard`: returns 5 counts (`totalShipments`, `activeShipments`, `delayedShipments`, `openExceptions`, `resolvedExceptions`), with exception counts scoped by role.
   - `GET /api/reports`: MongoDB aggregations for `shipmentStatusDistribution`, `categoryBreakdown`, `statusDistribution`, and `resolutionPerformance` (avg hours from `createdAt` to `resolvedAt`).
   - `GET /api/reports/exceptions.csv`: streams formula-injection-safe CSV using a Mongoose `.cursor({ batchSize: 250 })`.
6. **Platform & Observability** (`app.js`, `server.js`, `config/env.js`, `config/db.js`, `utils/logger.js`, `middleware/errorHandler.js`):
   - Helmet, strict CORS (`CLIENT_URL`), 1MB JSON limit, `X-Request-Id` correlation, structured JSON logging, `/api/health` DB ping, graceful `SIGTERM`/`SIGINT` shutdown.

### 1.2 Frontend Modules (`client/src/`)
- **Shell & Navigation (`components/AppShell.jsx`)**: Dark navy sidebar (`#101c2d`) with cyan (`#22d3ee`) accents, 4 top-level links (`Overview`, `Shipments`, `Exceptions`, `Reports`), static `"System ready"` pill, mobile top nav, user badge + logout button.
- **Routing (`App.jsx`, `auth/RouteGuards.jsx`)**: `RequireGuest` (`/login`, `/register`) and `RequireAuth` (workspace + `roles={["admin"]}` for `/shipments/new` and `/shipments/:id/edit`).
- **API Client (`lib/api.js`)**: Cookie credentials, `X-Request-Id`, `AbortController`, 1x GET/HEAD retry on 502/503/504/network error, 401 redirect callback.
- **Pages**: `AuthPages.jsx`, `DashboardPage.jsx`, `ShipmentsPage.jsx`, `ShipmentDetailPage.jsx`, `ShipmentFormPage.jsx`, `ExceptionsPage.jsx`, `ExceptionFormPage.jsx`, `ExceptionDetailPage.jsx`, `ReportsPage.jsx`.

---

## 2. Reusable Components & Patterns

| Asset | Location | Reuse Value for Upgrade |
|---|---|---|
| `authenticate`, `authorize(...roles)` | `server/src/middleware/auth.js` | Directly reusable for new roles (`dispatcher`, `driver` if added) and new routes |
| `httpError`, `errorHandler` | `server/src/utils/httpError.js`, `middleware/errorHandler.js` | Reusable error pipeline (needs sanitization for `11000` and `SyntaxError`) |
| `requestObservability`, `log`, `logError` | `server/src/utils/logger.js` | Reusable structured logging across new services/controllers |
| `toCsvRow`, `escapeCsvCell` | `server/src/utils/csv.js` | Reusable for shipment, order, and audit log CSV exports |
| `apiRequest`, `apiDownload`, `ApiError` | `client/src/lib/api.js` | Reusable across all new frontend modules |
| `AuthProvider`, `RequireAuth` | `client/src/auth/AuthContext.jsx`, `RouteGuards.jsx` | Reusable for role-gated routes and session bootstrap |
| `AppShell` | `client/src/components/AppShell.jsx` | Base layout shell to evolve into the Control Tower navigation |

---

## 3. Missing Operational Workflows & Product Gaps

1. **No Customer or Order Entities**: Shipments store flat `senderName` and `recipientName` strings. There is no `Customer` directory, SLA/contract tier, billing/account reference, or `Order` entity linking multiple shipments or line items to a customer.
2. **No Fleet, Vehicle, or Driver Management**: No `Vehicle` or `Driver` models exist. Shipments cannot be assigned to a physical truck/van or driver, and there is no capacity, maintenance status, or driver availability tracking.
3. **No Dispatch Planning & Assignment**: No `Dispatch` / `Route` / `Trip` workflow exists to group shipments into runs, assign vehicles and drivers, track departure/arrival windows, or balance fleet utilization.
4. **No Proof of Delivery (POD)**: Delivering a shipment only records a text milestone (`status: "delivered"`). There is no recipient signature/confirmation name, delivery condition, timestamped POD record, photo/document metadata, or discrepancy flag.
5. **No Centralized Activity & Audit Log**: `activityLog` is embedded inside individual `Shipment` and `ShipmentException` documents, making cross-entity audit queries (e.g., "all actions by user X today" or "all dispatch changes") impossible without scanning every collection.
6. **Limited Command Center & Live Operations**: `DashboardPage.jsx` only renders 5 static count cards and 2 marketing-style navigation cards. There is no live SLA-at-risk queue, unassigned dispatch/exception triage board, fleet utilization summary, or operational timeline.
7. **Limited Analytics**: `ReportsPage.jsx` lacks date-range filtering, on-time delivery (OTD) rate, carrier/driver performance, SLA breach trends, or shipment CSV export.
8. **UX & Visual Hierarchy Gaps**:
   - Navigation uses cyan accents instead of the target restrained orange (`#f97316` / `#ea580c`) enterprise logistics palette on dark navy (`#0f172a` / `#101c2d`).
   - No global search bar, no reusable data table / status badge / drawer / modal / empty-state primitives, and `ShipmentFormPage.jsx` has a known error-state bug (`if (isEditing && error)` hides the entire edit form on submit error).

---

## 4. Architectural Risks & Potential Breaking Changes

1. **Embedded Array Growth**: `Shipment.milestones`, `Shipment.activityLog`, and `ShipmentException.activityLog` are unbounded embedded arrays. Moving to or supplementing with a dedicated `AuditLog` collection prevents hitting MongoDB's 16MB document limit on high-volume records.
2. **Optimistic Concurrency (`__v`)**: `Shipment` and `ShipmentException` enable `optimisticConcurrency: true`, but controllers re-fetch the latest document before saving rather than validating a client-supplied version. Concurrent dispatch/assignment edits from two tabs will silently overwrite unless `expectedVersion` is checked or atomic `findOneAndUpdate` guards are used.
3. **Backward Compatibility of `Shipment` Fields**: Existing shipments have `senderName`, `recipientName`, `origin`, `destination` without `customerId`, `orderId`, `dispatchId`, or `driverId`. All new reference fields on `Shipment` MUST be optional (`default: null`) so existing records and existing API consumers continue working seamlessly.
4. **Role Expansion Risk**: Existing `User.role` enum is `["admin", "agent"]`. Introducing new capabilities must preserve `"admin"` and `"agent"` permissions so existing tests, seed scripts, and user accounts do not break.
5. **Error Handler Leaks**: `errorHandler.js` currently exposes raw MongoDB `E11000` messages and `SyntaxError` messages; this should be hardened before adding more unique-indexed collections (`customers`, `orders`, `vehicles`, `drivers`).
6. **Rate Limiting Store**: `express-rate-limit` uses in-memory storage, which does not share state across horizontally scaled API instances.
