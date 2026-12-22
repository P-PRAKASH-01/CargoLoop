# CargoLoop — Product Upgrade Blueprint (Upgrade Step 2)

**Date:** 2026-12-16  
**Objective:** Define the target Information Architecture, Navigation, User Journeys, UX Design System, and API Surface to evolve CargoLoop into a Logistics Operations & Control Tower platform while preserving all existing modules.

---

## 1. Information Architecture & Navigation

### 1.1 Visual & UX System
- **Palette**: Dark navy primary navigation (`#0f172a` / `#101c2d`), crisp slate canvas (`#f4f6f9`), pure white elevated surfaces (`#ffffff`) with `1px` `#e2e8f0` borders, and restrained **safety orange** (`#ea580c` / `#f97316`) for primary operational CTAs, active nav indicators, and critical attention badges (replacing the current cyan accents).
- **Typography**: `Inter` with tabular numerals (`tabular-nums`) for all tracking IDs, SLA timers, counts, weights, and timestamps.
- **Reusable UI Primitives** (`client/src/components/ui/`):
  - `DataTable`: sortable/paginated table with loading skeleton, empty state, and row action slots.
  - `StatusBadge`: unified semantic pills for shipments, dispatches, fleet, orders, exceptions, and POD.
  - `KpiStrip`: compact operational metric bar backed strictly by live MongoDB queries.
  - `SlideOverDrawer` / `TimelineList`: for quick inspection and comprehensive event timelines.
  - `AlertBanner`: consistent error, warning, and success feedback without replacing form state.

### 1.2 Sidebar Navigation Hierarchy
Grouped into 4 operational domains (mobile-responsive horizontal/drawer nav):

1. **Command Center**
   - `/` — **Control Tower** (Live operations overview: KPIs, SLA-at-risk shipments, unassigned dispatches, open/critical exceptions, active fleet status, recent audit feed).
2. **Operations**
   - `/orders` — **Orders** (Customer orders, fulfillment status, linked shipments).
   - `/shipments` — **Shipments** (Consignment register, lifecycle tracking, POD status).
   - `/dispatch` — **Dispatch Board** (Planning & assignment of shipments to vehicles and drivers).
   - `/operations` — **Live Operations** (Active transit board: in-transit, out-for-delivery, delayed runs, milestone recording — strictly database-backed, no fabricated GPS).
3. **Resources**
   - `/customers` — **Customers** (Accounts, contacts, SLA tiers, order/shipment history).
   - `/fleet` — **Fleet & Drivers** (Vehicles, capacity/status, driver directory & availability).
4. **Governance & Insights**
   - `/exceptions` — **Exceptions** (Incident queue, assignment, investigation notes, resolution).
   - `/reports` — **Analytics** (OTD rate, SLA compliance, exception & resolution trends, CSV exports).
   - `/audit-logs` — **Audit Logs** (Admin-only centralized system activity trail).

*Note:* Existing routes (`/shipments`, `/shipments/new`, `/shipments/:id`, `/shipments/:id/edit`, `/exceptions`, `/exceptions/new`, `/exceptions/:id`, `/reports`, `/login`, `/register`) remain intact and bookmarkable.

---

## 2. Core User Journeys

### 2.1 Order-to-Delivery Lifecycle (Admin / Dispatcher)
1. **Customer & Order Intake**: Admin selects or creates a `Customer` (`/customers`), creates an `Order` (`/orders/new`) with origin, destination, SLA target, and priority, and generates one or more linked `Shipment` records.
2. **Dispatch Planning**: On `/dispatch`, Admin views unassigned shipments alongside available `Vehicle` and `Driver` pairs, creates a `Dispatch` run, and assigns shipments (transitioning dispatch from `planned` → `assigned` → `dispatched`).
3. **Transit & Milestone Operations**: Operations Agent (or Admin) monitors `/operations` or `/shipments/:id`, records real operational milestones (`picked_up` → `in_transit` → `out_for_delivery` or `delayed`) with location/notes.
4. **Proof of Delivery (POD)**: When marking a shipment `delivered` (via `/shipments/:id` or `/operations`), the operator records a `ProofOfDelivery` entry (recipient name, condition: `intact` | `damaged` | `partial`, delivery notes, optional signature/photo reference metadata). If `damaged` or `partial`, the UI offers a one-click workflow to log a linked `ShipmentException`.

### 2.2 Exception & Incident Management (Admin & Agent)
1. Agent or Admin reports an exception on a shipment (or directly from a `partial`/`damaged` POD).
2. Admin assigns the exception to an Operations Agent.
3. Assigned Agent records investigation notes, transitions status (`open` → `investigating` → `resolved`), and logs corrective action.
4. Every state change writes to both the exception's `statusHistory` and the centralized `AuditLog`.

### 2.3 Control Tower Monitoring (Admin & Agent)
- Opening `/` immediately surfaces actionable queues (not decorative cards):
  - **At-Risk / Delayed Shipments** (overdue `expectedDelivery` or `status === "delayed"`).
  - **Unassigned Dispatches / Shipments** awaiting fleet allocation (Admin).
  - **My Assigned Exceptions** (Agent) / **Critical Open Exceptions** (Admin).
  - **Fleet Readiness** (`available` vs `on_route` vs `maintenance` vehicles).

---

## 3. API Changes (Additive & Backward-Compatible)

All new endpoints mount under `/api/*`, use `authenticate`, enforce `authorize(...)`, validate inputs with explicit allowlists, support pagination (`page`, `limit <= 100`), and emit structured `AuditLog` entries.

### 3.1 New API Modules
- **`/api/customers`** (`admin` write, `admin`/`agent` read):
  - `GET /api/customers` (paginated, search `q` by name/code/email, filter `tier`/`status`)
  - `POST /api/customers`, `GET /api/customers/:id`, `PATCH /api/customers/:id`
- **`/api/orders`** (`admin` write, `admin`/`agent` read):
  - `GET /api/orders` (paginated, filter `status`, `customerId`, `priority`, search `q`)
  - `POST /api/orders`, `GET /api/orders/:id`, `PATCH /api/orders/:id`
  - `POST /api/orders/:id/shipments` (create shipment linked to order & customer)
- **`/api/fleet`** (`admin` write, `admin`/`agent` read):
  - `GET /api/fleet/vehicles`, `POST /api/fleet/vehicles`, `PATCH /api/fleet/vehicles/:id`
  - `GET /api/fleet/drivers`, `POST /api/fleet/drivers`, `PATCH /api/fleet/drivers/:id`
- **`/api/dispatches`** (`admin` create/assign, `admin`/`agent` read & status update):
  - `GET /api/dispatches` (paginated, filter `status`, `driverId`, `vehicleId`)
  - `POST /api/dispatches`, `GET /api/dispatches/:id`, `PATCH /api/dispatches/:id`
  - `POST /api/dispatches/:id/status` (`planned` → `assigned` → `in_progress` → `completed` / `cancelled`)
- **`/api/shipments/:id/pod`** (`admin` or `agent` on milestone/delivery):
  - `POST /api/shipments/:id/pod` (records `ProofOfDelivery` and atomically transitions shipment to `delivered` if not already)
  - `GET /api/shipments/:id/pod`
- **`/api/audit-logs`** (`admin`-only):
  - `GET /api/audit-logs` (paginated, filter `entityType`, `entityId`, `actorId`, `action`, `from`/`to` dates)

### 3.2 Enhanced Existing Endpoints (Non-Breaking)
- **`GET /api/dashboard`**: Retains all 5 existing keys (`totalShipments`, `activeShipments`, `delayedShipments`, `openExceptions`, `resolvedExceptions`) and adds `controlTower` object (`overdueShipments`, `unassignedShipments`, `activeDispatches`, `availableVehicles`, `deliveredToday`, `atRiskQueue[]`, `recentActivity[]`).
- **`GET /api/reports`**: Retains existing breakdown keys and adds `onTimeDeliveryRate`, `dispatchUtilization`, and optional `?from=&to=` date-range filtering.
- **`GET /api/reports/shipments.csv`**: New CSV export alongside existing `/api/reports/exceptions.csv`.
- **`POST /api/shipments` & `PATCH /api/shipments/:id`**: Accept optional `customerId`, `orderId`, `weightKg`, `serviceLevel`. Existing payloads without these fields remain 100% valid.
