# CargoLoop — Product Implementation Roadmap & Migration Plan (Upgrade Steps 3 & 4)

**Date:** 2026-12-16  
**Status:** Audit & Planning Only — Awaiting explicit approval before any code changes.

---

## 1. Feature Prioritization (P0 / P1 / P2)

### P0 — Essential for a Functional Logistics Platform

| Feature | Dependencies | Affected Files | Acceptance Criteria |
|---|---|---|---|
| **P0.1 Foundation Hardening & Shared Backend Helpers** | None | `server/src/middleware/errorHandler.js`, `server/src/utils/pagination.js` (new), `server/src/utils/audit.js` (new), `server/src/models/AuditLog.js` (new), `client/src/pages/ShipmentFormPage.jsx` | Raw `E11000` and `SyntaxError` messages are masked; `ShipmentFormPage` preserves edit form on submit error; `AuditLog` model records actor, action, entityType, entityId, summary, timestamp. |
| **P0.2 Enterprise UI Shell & Design System** | None | `client/src/components/AppShell.jsx`, `client/src/components/ui/*` (new), `client/tailwind.config.js`, `client/src/styles.css` | Dark navy sidebar (`#0f172a`/`#101c2d`) with restrained orange (`#ea580c`) accents; reusable `DataTable`, `StatusBadge`, `KpiStrip`, `AlertBanner`, `SlideOverDrawer` primitives; responsive mobile nav. |
| **P0.3 Customer & Order Management** | P0.1, P0.2 | `server/src/models/Customer.js`, `Order.js`, `Shipment.js` (optional refs), `server/src/controllers/customerController.js`, `orderController.js`, `routes/customerRoutes.js`, `orderRoutes.js`, `client/src/pages/CustomersPage.jsx`, `OrdersPage.jsx`, `OrderDetailPage.jsx` | Admin can create/edit customers and orders, search/filter/paginate both, and generate linked shipments from an order; existing standalone shipment creation continues working. |
| **P0.4 Fleet & Driver Management** | P0.1, P0.2 | `server/src/models/Vehicle.js`, `Driver.js`, `server/src/controllers/fleetController.js`, `routes/fleetRoutes.js`, `client/src/pages/FleetPage.jsx` | Admin can register/update vehicles and drivers with unique unit/employee/license codes and availability statuses (`available`, `on_route`/`on_duty`, `maintenance`). |
| **P0.5 Dispatch Planning & Assignment** | P0.3, P0.4 | `server/src/models/Dispatch.js`, `server/src/controllers/dispatchController.js`, `routes/dispatchRoutes.js`, `client/src/pages/DispatchPage.jsx` | Admin can create dispatch runs assigning available vehicle + driver + shipments; status transitions enforce availability checks and update vehicle/driver/shipment states consistently. |
| **P0.6 Proof of Delivery (POD)** | P0.1, P0.2 | `server/src/models/ProofOfDelivery.js`, `server/src/controllers/shipmentController.js` (or `podController.js`), `routes/shipmentRoutes.js`, `client/src/pages/ShipmentDetailPage.jsx` | Recording POD captures recipientName, condition (`intact`/`damaged`/`partial`), location, notes, and timestamp; enforces 1 POD per shipment; transitions shipment to `delivered`; offers 1-click exception creation if `damaged`/`partial`. |
| **P0.7 Logistics Command Center** | P0.3–P0.6 | `server/src/controllers/reportController.js`, `client/src/pages/DashboardPage.jsx` | All KPIs and queues (`atRiskQueue`, `unassignedShipments`, `activeDispatches`, `fleetReadiness`, `recentActivity`) come from live MongoDB queries; zero hardcoded stats. |

### P1 — High-Value Differentiators

| Feature | Dependencies | Affected Files | Acceptance Criteria |
|---|---|---|---|
| **P1.1 Live Operations Board** | P0.5, P0.6 | `client/src/pages/LiveOperationsPage.jsx`, `server/src/controllers/shipmentController.js` | Dedicated operational view of active/delayed shipments and in-progress dispatches with inline milestone recording and POD trigger; no fabricated GPS coordinates. |
| **P1.2 Enhanced Operational Analytics & Exports** | P0.3–P0.6 | `server/src/controllers/reportController.js`, `routes/reportRoutes.js`, `client/src/pages/ReportsPage.jsx` | Date-range filtering (`from`/`to`), On-Time Delivery (OTD) rate, dispatch utilization, exception resolution trends, and `GET /api/reports/shipments.csv` export. |
| **P1.3 Centralized Audit Log Viewer** | P0.1 | `server/src/routes/auditRoutes.js`, `controllers/auditController.js`, `client/src/pages/AuditLogsPage.jsx` | Admin-only paginated & filterable audit trail (`entityType`, `actor`, `action`, date range) across all platform mutations. |
| **P1.4 Repeatable Demo Seed Script** | P0.3–P0.6 | `server/scripts/seedDemo.js` (new), `server/package.json` | Idempotent CLI script (`npm run seed:demo --workspace server`) populating realistic customers, orders, fleet, drivers, shipments, dispatches, milestones, PODs, exceptions, and audit logs. |

### P2 — Optional Future Improvements

| Feature | Dependencies | Affected Files | Acceptance Criteria |
|---|---|---|---|
| **P2.1 Dedicated Dispatcher & Driver Roles** | P0.5 | `User.js`, `middleware/auth.js`, `RouteGuards.jsx` | Fine-grained `"dispatcher"` and `"driver"` roles with scoped mobile-friendly driver run sheet view. |
| **P2.2 Shared Rate-Limit Store (Redis)** | None | `server/src/routes/authRoutes.js`, `config/env.js` | Externalize `express-rate-limit` store for multi-instance horizontal scaling. |
| **P2.3 Automated Notifications / Webhooks** | P0.6, P0.7 | `server/src/services/` | Outbound webhook or email alerts on `critical` exceptions and SLA breaches. |

---

## 2. Migration and Compatibility Plan

### 2.1 Preserving Existing Records & Workflows
- **Additive Schema Strategy**: Every new field on `Shipment` (`customer`, `order`, `dispatch`, `serviceLevel`, `weightKg`, `deliveredAt`) and `ShipmentException` (`dispatch`, `proofOfDelivery`) is **optional with `default: null`** (or `"standard"` for `serviceLevel`). Existing documents without these fields remain valid under Mongoose validation and render cleanly (`"—"` or `"Unlinked"` in UI).
- **Backward-Compatible APIs**:
  - `POST /api/shipments` and `PATCH /api/shipments/:id` continue accepting the existing 5-field payload (`origin`, `destination`, `senderName`, `recipientName`, `expectedDelivery`).
  - `GET /api/dashboard` and `GET /api/reports` preserve all existing response keys while adding new control-tower and analytics fields.
  - Existing `User` roles (`"admin"`, `"agent"`) retain all current permissions.
- **No Destructive Migrations Required**: Existing `Shipment.activityLog` and `ShipmentException.activityLog` arrays are preserved for historical records; new mutations write to both the local record (where applicable) and the centralized `AuditLog` collection.

### 2.2 Schema Migration & Index Verification
- Provide an idempotent migration/backfill script (`server/scripts/migratePhase9.js`) that:
  1. Calls `.init()` / `syncIndexes()` on all models to ensure new unique and compound indexes are built before traffic.
  2. Backfills `deliveredAt` on existing `status: "delivered"` shipments from their `"delivered"` milestone `occurredAt` (if present).
- **Zero-Downtime Rollout Order**:
  1. Deploy schema & index updates + additive backend APIs.
  2. Run `migratePhase9.js` (idempotent).
  3. Deploy upgraded React client.

### 2.3 Demonstration Seed Script (`seedDemo.js`)
- Must be strictly opt-in (`npm run seed:demo --workspace server`), guarded against running accidentally in `NODE_ENV=production` unless explicitly forced, and idempotent (checking by unique codes like `CUST-DEMO-01`, `TRK-101`, `CL-DEMO-...`).
- Never uses real user credentials or production secrets.

### 2.4 Backward Compatibility Risks & Mitigations
1. **UI Route Collisions**: Existing bookmarks (`/shipments`, `/shipments/new`, `/exceptions`, `/reports`) must stay mounted at their exact paths in `client/src/App.jsx`.
2. **Existing Test Suite**: All 36 server tests and 11 client tests must continue passing at every milestone without weakening assertions.
3. **Standalone MongoDB vs Replica Set**: Transaction-wrapped dispatch updates must gracefully fall back to sequential atomic updates with compensating rollback if the connected MongoDB is a standalone instance (e.g., local dev or `MongoMemoryServer` single-node).

---

## 3. Recommended Implementation Sequence

1. **Milestone 1 (Foundation & Design System)**: `P0.1` + `P0.2` (error handler fixes, `AuditLog`, shared pagination/validation utils, `ShipmentFormPage` fix, navy+orange `AppShell` + UI primitives).
2. **Milestone 2 (Core Domain Entities)**: `P0.3` + `P0.4` (Customers, Orders, Vehicles, Drivers — models, APIs, tests, UI pages).
3. **Milestone 3 (Dispatch & POD)**: `P0.5` + `P0.6` (Dispatch board, vehicle/driver assignment, Proof of Delivery + damaged-POD exception flow).
4. **Milestone 4 (Control Tower, Live Ops, Analytics & Audit)**: `P0.7` + `P1.1` + `P1.2` + `P1.3` + `P1.4` (Command Center dashboard, Live Operations board, OTD analytics + shipment CSV, Audit Log viewer, `seedDemo.js`).
5. **Milestone 5 (Verification)**: Full regression suite, RBAC verification across all new endpoints, production build, and QA sign-off.
