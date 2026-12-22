# CargoLoop — Logistics Operations & Control Tower Platform

## 1. Project Description

**CargoLoop** is a full-stack MERN (MongoDB, Express.js, React.js, Node.js) Logistics Operations & Control Tower platform designed to centralize consignment tracking, order fulfillment, fleet dispatch, Proof of Delivery (POD), and delivery exception resolution.

### Problem Solved
Logistics teams often rely on fragmented spreadsheets and disconnected tools to track shipments, assign vehicles and drivers, investigate delays or damaged parcels, and calculate delivery SLA performance. This fragmentation causes slow exception response times, inconsistent status histories, and poor visibility into operational bottlenecks.

### Relevance to Logistics & Supply Chain Management
CargoLoop unifies the end-to-end operational lifecycle—from customer account and order intake through dispatch planning, milestone tracking, Proof of Delivery, and exception remediation—while maintaining an immutable audit trail and real-time database-backed analytics.

### Intended User Base
- **Logistics Administrators / Dispatchers**: Manage customer accounts, orders, fleet vehicles, drivers, dispatch runs, shipment creation/editing, exception assignment, and system-wide audit logs.
- **Operations Agents**: Monitor live transit operations, record shipment milestones, capture Proof of Delivery, report and investigate delivery exceptions, and track resolution performance.

---

## 2. Features and Functionality

### Major Features
- **Logistics Command Center (Control Tower)**: Live database-backed KPIs (active shipments, delayed/overdue counts, open exceptions, active dispatches, available fleet, daily deliveries), at-risk shipment queue, and recent operational event stream.
- **Customer & Order Management**: Customer directory with SLA tiers (`standard`, `silver`, `gold`, `enterprise`), order lifecycle (`draft`, `confirmed`, `in_fulfillment`, `completed`, `cancelled`), line items, and one-click shipment generation from orders.
- **Fleet & Driver Management**: Vehicle registry (unit codes, plates, type, capacity, status: `available`, `on_route`, `maintenance`, `retired`) and driver directory (`available`, `on_duty`, `off_duty`, `inactive`).
- **Dispatch Planning & Assignment**: Assign available vehicles, drivers, and unassigned active shipments into dispatch runs with lifecycle transitions (`planned` → `assigned` → `in_progress` → `completed`/`cancelled`) that automatically synchronize vehicle and driver availability.
- **Shipment Lifecycle & Milestone Tracking**: Auto-generated unique `CL-*` tracking numbers, search by tracking prefix or text index, status filtering, and a strict 7-state milestone DAG (`created`, `picked_up`, `in_transit`, `out_for_delivery`, `delayed`, `delivered`, `cancelled`).
- **Live Operations & GPS Fleet Map**: Consolidated operational view of in-progress dispatches, active transit shipments, live **Leaflet + OpenStreetMap** truck tracking via **Traccar** + **Socket.IO**, and automated **2dsphere** destination geofence arrival triggers.
- **Proof of Delivery (POD) & Client OTP**: Mobile-first **Driver POD** page (`/driver`) with 6-digit client SMS OTP verification (**MSG91** / local dev mock), photo proof upload, delivery condition (`intact`, `damaged`, `partial`), signature reference, and automatic transition to `delivered`.
- **Shipment Exception Management**: Full incident workflow (`open` → `investigating` → `resolved` → `open`/`closed`), agent assignment with assignment history, investigation notes, mandatory corrective actions on resolution, and reopen support.
- **Operational Analytics & CSV Export**: Date-range filtering, On-Time Delivery (OTD) rate, shipment/dispatch/exception breakdowns, average resolution hours, and formula-injection-safe streaming CSV exports for both shipments and exceptions.
- **Centralized Audit Logs**: Admin-only searchable and filterable trail of mutations across all entities.

### Role-Based Access Control (RBAC)
- **Public**: Registration (`POST /api/auth/register`, always creates an `agent` account) and Login (`POST /api/auth/login`).
- **Operations Agent (`agent`)**: Read access to customers, orders, fleet, dispatches, and shipments; record shipment milestones and PODs; create exceptions; add investigation notes and update status on assigned exceptions; view scoped dashboard/reports and export scoped CSVs.
- **Administrator (`admin`)**: Full operational control including creating/editing customers, orders, vehicles, drivers, dispatches, and shipments; assigning exceptions; viewing organization-wide analytics and CSVs; and accessing `/api/audit-logs` and `/api/users/agents`.

---

## 3. Technologies Used

### Frontend
- **React 19** (`react`, `react-dom`)
- **React Router 7** (`react-router-dom`)
- **Tailwind CSS 3** (`tailwindcss`, `postcss`, `autoprefixer`)
- **Vite 6** (`vite`, `@vitejs/plugin-react`)
- **Leaflet** (`leaflet`) & **Socket.IO Client** (`socket.io-client`)

### Backend
- **Node.js** (`>=20.19.0`, ES Modules)
- **Express.js 5** (`express`)
- **Socket.IO** (`socket.io`) for real-time vehicle & geofence broadcasts
- **Traccar** (Docker) for 4G GPS device protocol decoding & webhook forwarding
- **MSG91** (optional, with local mock fallback) for client delivery OTP SMS

### Database
- **MongoDB**
- **Mongoose 9** (`mongoose`)

### Authentication and Security
- **JSON Web Tokens** (`jsonwebtoken`, HS256, 1-hour expiration, `sessionVersion` revocation)
- **HttpOnly, SameSite=Strict Session Cookies** (`cargoloop_session`, `Secure` in production)
- **bcryptjs** (`bcryptjs`, cost factor 12, constant-time dummy verification on unknown accounts)
- **Helmet** (`helmet`)
- **CORS** (`cors`, restricted to configured `CLIENT_URL`)
- **Express Rate Limit** (`express-rate-limit` on `/api/auth/register` and `/api/auth/login`)

### Development and Deployment Tools
- **npm Workspaces** (`server`, `client`)
- **Node.js Built-in Test Runner** (`node --test`)
- **MongoDB Memory Server** (`mongodb-memory-server`) for isolated integration tests
- **Concurrently** (`concurrently`) for parallel dev execution
- **dotenv** (`dotenv`) for environment configuration

---

## 4. System Architecture

CargoLoop follows a decoupled three-tier MERN architecture. The React single-page application communicates with the Express REST API over JSON/HTTP using `HttpOnly` cookie credentials (proxied via Vite at `/api` in development). The Express API enforces authentication, RBAC, and input validation before interacting with MongoDB via Mongoose models and emitting structured JSON logs and centralized audit records.

```mermaid
flowchart LR
    Browser["React 19 + Vite SPA\n(client/src)"] -->|"HTTPS /api/*\nHttpOnly Cookie + X-Request-Id"| Express["Express 5 REST API\n(server/src/app.js)"]
    Express --> Auth["Auth & RBAC Middleware\n(JWT + sessionVersion)"]
    Auth --> Controllers["Domain Controllers\n(Shipments, Orders, Fleet,\nDispatch, POD, Exceptions, Reports)"]
    Controllers --> Validation["Schema & Input Validators\n(State Machines + Allowlists)"]
    Controllers --> Mongoose["Mongoose 9 ODM"]
    Mongoose --> MongoDB[("MongoDB\nUsers, Customers, Orders,\nVehicles, Drivers, Dispatches,\nShipments, POD, Exceptions, AuditLogs")]
```

### Major Application Modules
- **`server/src/config/`**: Environment validation (`env.js`) and MongoDB connection tuning (`db.js`).
- **`server/src/middleware/`**: JWT/cookie authentication, role authorization (`auth.js`), and normalized error masking (`errorHandler.js`).
- **`server/src/models/`**: Mongoose schemas with unique/compound/text indexes and optimistic concurrency (`User`, `Customer`, `Order`, `Vehicle`, `Driver`, `Dispatch`, `Shipment`, `ProofOfDelivery`, `ShipmentException`, `AuditLog`).
- **`server/src/controllers/` & `routes/`**: REST endpoints for auth, customers, orders, fleet, dispatches, shipments/POD, exceptions, dashboard/reports/CSV, users, and audit logs.
- **`client/src/`**: `AuthContext` & `RouteGuards`, `api.js` (with `AbortController` and safe `GET`/`HEAD` retries), dark-navy/orange `AppShell`, and domain pages.

---

## 5. Setup and Execution Instructions

### Prerequisites
- **Node.js** `>= 20.19.0`
- **npm** `>= 10`
- **MongoDB** (local instance or MongoDB Atlas connection string)

### 1. Clone the Repository
```bash
git clone https://github.com/P-PRAKASH-01/CargoLoop.git
cd CargoLoop
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy the example file to `.env` in the repository root and update values with your own local/deployment settings:
```bash
cp .env.example .env
```
Required variables in `.env`:
- `MONGODB_URI`: MongoDB connection URI (e.g., `mongodb://127.0.0.1:27017/cargoloop`)
- `JWT_SECRET`: Unique random secret of at least 32 bytes
- `PORT`: API server port (default `5000`)
- `CLIENT_URL`: Browser origin (e.g., `http://localhost:5173`; must be `https://` in production)
- `TRUST_PROXY`: Number of trusted reverse-proxy hops (`0` when directly exposed)
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ chars): Used only by the initial admin seed script
- `TRACCAR_WEBHOOK_SECRET` (required in production, 16+ random bytes): Shared secret for `X-Traccar-Secret` on `POST /api/telemetry/traccar` (injected into Traccar config at container startup via `traccar/entrypoint.sh`)
- `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID` (required in production): Live 10-minute SMS OTP delivery via MSG91 (local dev/test uses explicit mock logging when unset; production fails closed)
- `POD_UPLOAD_DIR` (optional): Local filesystem directory for authenticated POD photo storage (served via `GET /api/shipments/:id/pod/photo`, not public static files)

### 4. Initialize Indexes, Seed Admin & Optional Demo Data
```bash
# Verify MongoDB indexes
npm run migrate:phase9 --workspace server

# Create the initial administrator account
npm run seed:admin --workspace server

# (Optional, non-production) Populate repeatable demonstration records
npm run seed:demo --workspace server
```

### 5. Run Backend and Frontend
Run both concurrently from the root:
```bash
npm run dev
```
Or run them individually:
```bash
# Backend API (http://localhost:5000)
npm run dev --workspace server

# Frontend Vite dev server (http://localhost:5173)
npm run dev --workspace client
```

### 6. Run Tests and Production Build
```bash
# Run all server and client automated tests
npm test

# Build the production frontend bundle (client/dist/)
npm run build
```

---

## 6. Screenshots / Demo

> **Note:** Live browser screenshots were not captured in this environment. Below are clearly marked placeholders for the primary Control Tower screens once captured from a running local instance (`npm run dev`).

- `[Screenshot Placeholder 1: Login & Registration — Dark Navy & Safety Orange Auth Split Layout]`
- `[Screenshot Placeholder 2: Logistics Command Center (/) — Live KPIs, At-Risk Shipments, Operational Events]`
- `[Screenshot Placeholder 3: Orders & Shipments Lifecycle — Order Detail with Linked Shipment & POD Capture]`
- `[Screenshot Placeholder 4: Dispatch Board (/dispatch) — Vehicle/Driver Assignment & Active Run Status]`
- `[Screenshot Placeholder 5: Exceptions & Analytics (/exceptions, /reports) — Resolution Workflow & OTD Metrics]`

---

## 7. CodeZero Experience

| Activity | Description |
|---|---|
| **Request** | Conduct a comprehensive codebase audit of CargoLoop (`docs/PHASE_8_CODEBASE_AUDIT.md`) before making any edits. |
| **AI Assistance** | Inspected all server and client files, mapped routes/models/RBAC rules, and surfaced concrete issues including `ShipmentFormPage.jsx` hiding the edit form on submit errors and `errorHandler.js` leaking raw MongoDB `E11000` / `SyntaxError` messages. |
| **Independent Verification** | Ran `npm test` (36 server + 11 client baseline tests) and `npm run build` directly against the repository to verify baseline health prior to changes. |
| **Outcome** | Produced an accurate, evidence-backed audit report and prioritized fixes without breaking existing modules. |

| Activity | Description |
|---|---|
| **Request** | Architect and implement the CargoLoop Control Tower upgrade (Customers, Orders, Fleet, Drivers, Dispatches, Proof of Delivery, Audit Logs, Live Operations, and OTD Analytics). |
| **AI Assistance** | Designed backward-compatible Mongoose schemas, additive `/api/*` endpoints with strict input allowlists and RBAC, and the dark-navy/orange React UI shell and pages. |
| **Independent Verification** | Wrote and executed `server/test/upgrade.test.js` against an isolated `MongoMemoryServer` instance to verify customer/order creation, dispatch state transitions, POD uniqueness, OTD calculations, CSV exports, and admin-only audit log access. |
| **Outcome** | Delivered the full Control Tower feature set while keeping all existing shipment and exception workflows backward-compatible. |

| Activity | Description |
|---|---|
| **Request** | Execute Phase 8 comprehensive QA testing (functional, API/integration, RBAC matrix, database integrity, and bug fixing). |
| **AI Assistance** | Audited new dispatch and order controllers for edge cases, identified a gap where `in_progress` dispatches could still accept `vehicleId`/`driverId` changes in `PATCH /api/dispatches/:id`, and authored `server/test/qa_comprehensive.test.js`. |
| **Independent Verification** | Executed `npm test` (41+ server tests and 11 client tests) and `npm run build` after the final bug fixes, observing all tests passing and the 69-module Vite production bundle succeeding. |
| **Outcome** | Verified RBAC enforcement across all 16 admin-only endpoints, session invalidation on logout, empty-dataset behavior, and dispatch integrity locks. |

---

## 8. GitHub Repository

- **Repository URL:** [https://github.com/P-PRAKASH-01/CargoLoop](https://github.com/P-PRAKASH-01/CargoLoop)
