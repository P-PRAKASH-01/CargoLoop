# CargoLoop — Phase 8.1: Repository and Codebase Audit

**Date:** 2026-12-16  
**Scope:** Full read-only inspection of the CargoLoop MERN repository (`client/`, `server/`, root configuration, and automated tests). No source files were modified during this audit.

---

## 1. Architecture Overview

### 1.1 Monorepo & Tooling
- **Root (`package.json`)**: npm workspaces (`server`, `client`), Node.js `>=20.19.0`, `concurrently` for local development (`npm run dev`), `npm run build` for client production bundle, `npm test` running `node --test` in both workspaces.
- **Git Working Tree**: Prior uncommitted Phase 7/stabilization changes exist in the working tree (modified files across `client/`, `server/`, `.env.example`, `README.md`, `package.json`, and untracked files `server/src/config/env.js`, `server/src/utils/logger.js`, `server/test/env.test.js`, `server/test/http.test.js`, `server/test/integration.test.js`).

### 1.2 Backend Architecture (`server/`)
- **Runtime & Framework**: ES Modules (`"type": "module"`), Express `^5.1.0` (native async error forwarding to `errorHandler`), Mongoose `^9.13.6`.
- **Entrypoint (`server/src/server.js`)**:
  - Loads `.env` from repo root or `server/.env` via `loadEnvironment()`.
  - Validates environment variables (`MONGODB_URI`, `JWT_SECRET`, `PORT`, `CLIENT_URL`, `TRUST_PROXY`) before importing `app.js` and connecting to MongoDB.
  - Configures `trust proxy`, starts HTTP server, logs `server.started`, and handles `SIGTERM`/`SIGINT` graceful shutdown with a 10s forced-close fallback.
- **App Pipeline (`server/src/app.js`)**:
  - `helmet()` security headers.
  - `requestObservability` middleware (`server/src/utils/logger.js`) assigning/propagating UUID `X-Request-Id` and emitting structured JSON logs without request bodies, cookies, tokens, or PII.
  - `cors()` restricted to `CLIENT_URL` origin with `credentials: true`.
  - `express.json({ limit: "1mb" })`.
  - `GET /api/health` pinging MongoDB (`maxTimeMS: 1000`), returning `200` or `503`.
  - Route mounts: `/api/auth`, `/api/dashboard`, `/api/reports`, `/api/shipments`, `/api/exceptions`, `/api/users`.
  - `notFound` and `errorHandler` middleware.

### 1.3 Database Models (`server/src/models/`)
- **`User.js`**: `name` (2–80 chars), `email` (unique, lowercase, trimmed, max 254), `passwordHash` (`select: false`, bcrypt cost 12), `role` (`"admin" | "agent"`, default `"agent"`), `sessionVersion` (`select: false`, default `0`). `toJSON` strips `passwordHash`, `sessionVersion`, `__v`.
- **`Shipment.js`**: `trackingNumber` (unique, immutable, auto-generated `CL-<12 hex chars>` in `pre("validate")`), `origin`, `destination`, `senderName`, `recipientName`, `expectedDelivery`, `status` (7-state enum), embedded `milestones[]`, embedded `activityLog[]`, `createdBy` ref `User`. `optimisticConcurrency: true`. Indexes on `{ status: 1, createdAt: -1 }`, `{ createdAt: -1 }`, and text index `shipment_text_search` on `origin`, `destination`, `senderName`, `recipientName`.
- **`ShipmentException.js`**: `shipment` ref `Shipment` (indexed), `category`, `priority`, `description`, `status` (4-state enum, indexed), `assignedTo` ref `User` (indexed), `reportedBy` ref `User`, `assignedBy` ref `User`, embedded `investigationNotes[]`, `assignmentHistory[]`, `statusHistory[]`, `activityLog[]`, `resolvedAt`, `closedAt`. `optimisticConcurrency: true`. Compound indexes on `{ assignedTo: 1, status: 1, createdAt: -1 }`, `{ reportedBy: 1, createdAt: -1 }`, `{ category: 1, priority: 1 }`.

### 1.4 Authentication & Authorization (`server/src/middleware/auth.js`, `authController.js`, `authRoutes.js`)
- **JWT + HttpOnly Cookie**: HS256 JWT (`issuer: "cargoloop"`, `expiresIn: "1h"`, `sub`, `sessionVersion`) stored in `cargoloop_session` cookie (`httpOnly: true`, `sameSite: "strict"`, `secure: NODE_ENV === "production"`, `path: "/api"`, `maxAge: 3600000`). Also accepts `Authorization: Bearer <token>`.
- **Session Invalidation**: `logout` increments `User.sessionVersion` in MongoDB and clears the cookie. `authenticate` verifies `claims.sessionVersion === user.sessionVersion`.
- **Enumeration Protection**: `login` executes `verifyUnknownAccountPassword` with a dummy bcrypt hash when the email is not found and returns identical `401 INVALID_CREDENTIALS` responses.
- **Rate Limiting**: `express-rate-limit` (in-memory store) on `POST /api/auth/register` (5/hour) and `POST /api/auth/login` (10/15min).
- **RBAC**:
  - `admin`-only: `POST /api/shipments`, `PATCH /api/shipments/:id`, `PATCH /api/exceptions/:id/assignment`, `GET /api/users/agents`.
  - `admin` + `agent`: `GET /api/shipments`, `GET /api/shipments/:id`, `POST /api/shipments/:id/milestones`, `GET /api/exceptions`, `POST /api/exceptions`, `GET /api/exceptions/:id`, `POST /api/exceptions/:id/notes`, `POST /api/exceptions/:id/status`, `GET /api/dashboard`, `GET /api/reports`, `GET /api/reports/exceptions.csv`.
  - **Object-level scoping**: Agents see/export only exceptions where `assignedTo === user._id` or `reportedBy === user._id`; only the currently `assignedTo` agent (or `admin`) can mutate an exception (`notes`, `status`).

### 1.5 Frontend Architecture (`client/`)
- **Stack**: React `^19.1.0`, React Router `^7.6.2`, Tailwind CSS `^3.4.17`, Vite `^6.3.5` (with `/api` proxy to `http://localhost:5000`).
- **API Client (`client/src/lib/api.js`)**: Sends `credentials: "include"`, UUID `X-Request-Id`, JSON serialization, `AbortController` support, and 1 automatic retry (150ms delay) on `GET`/`HEAD` for network errors or `502`/`503`/`504`. Triggers `unauthorizedHandler` on `401` (except `/auth/login` and `/auth/register`).
- **Auth & Routing (`AuthContext.jsx`, `RouteGuards.jsx`, `App.jsx`)**: Bootstraps session via `GET /api/auth/me`, guards routes with `RequireGuest` and `RequireAuth` (including `roles={["admin"]}` for `/shipments/new` and `/shipments/:id/edit`).
- **Pages**: `AuthPages.jsx`, `DashboardPage.jsx`, `ShipmentsPage.jsx`, `ShipmentDetailPage.jsx`, `ShipmentFormPage.jsx`, `ExceptionsPage.jsx`, `ExceptionFormPage.jsx`, `ExceptionDetailPage.jsx`, `ReportsPage.jsx`.

---

## 2. Audit Findings

### 2.1 Bugs & Functional Defects

| ID | Severity | Location | Description |
|---|---|---|---|
| **AUD-01** | **High** | `client/src/pages/ShipmentFormPage.jsx` (lines 86–93) | When editing a shipment (`isEditing === true`), `if (isEditing && error)` replaces the entire form with a full-page error view. If `handleSubmit` fails (e.g., `400` validation error or `409` conflict), the user loses the form UI and cannot fix or resubmit their edits. |
| **AUD-02** | **Medium** | `server/src/middleware/errorHandler.js` (lines 18–38) | MongoDB duplicate key errors (`err.code === 11000`, e.g., duplicate email on `/api/auth/register`) return `409 DUPLICATE_RESOURCE` with the raw Mongoose/MongoDB `err.message`, exposing internal database name, collection name, index name, and duplicate key value. |
| **AUD-03** | **Medium** | `server/src/middleware/errorHandler.js` (lines 18–38) | Malformed JSON bodies trigger Express `SyntaxError` (`status: 400`), returning `code: "SyntaxError"` and raw parser `err.message` instead of a normalized `INVALID_JSON` / `INVALID_INPUT` code and safe message. |
| **AUD-04** | **Low** | `client/src/App.jsx` (lines 15–23) | Unused `SectionPlaceholder` component remains in `App.jsx`. |

### 2.2 Security-Sensitive Observations

| ID | Severity | Location | Observation |
|---|---|---|---|
| **SEC-01** | **Medium** | `server/src/middleware/errorHandler.js` | Information disclosure via raw `E11000` error messages on duplicate registration/resource creation (see AUD-02). |
| **SEC-02** | **Low** | `server/src/routes/authRoutes.js` | Rate limiters use in-memory storage (known limitation for multi-instance deployments). Non-auth endpoints have no rate limiting. |
| **SEC-03** | **Low** | `server/src/app.js` (line 15) | `allowedOrigin` is resolved from `process.env.CLIENT_URL` at module import time rather than via `validateEnvironment()` or lazy lookup; safe in `server.js` due to dynamic `import("./app.js")`, but fragile if `app.js` is imported before env setup. |
| **SEC-04** | **Info** | `server/src/middleware/auth.js` (lines 27–36) | `getAccessTokenFromRequest` accepts `Authorization: Bearer` tokens as a fallback to the `cargoloop_session` cookie. Client code strictly uses `credentials: "include"` and does not store tokens in `localStorage`. |

### 2.3 Duplicate Logic

1. **Pagination & ID parsing**: `parsePagination` and `parseId` are duplicated verbatim across `server/src/controllers/shipmentController.js` (lines 21–44) and `server/src/controllers/exceptionController.js` (lines 18–41).
2. **`recordActivity`**: Duplicated in `shipmentController.js` (lines 89–91) and `exceptionController.js` (lines 43–45).
3. **`requireObject`**: Duplicated across `server/src/validation/auth.js`, `server/src/validation/shipments.js`, and `server/src/validation/exceptions.js`.
4. **Status/Enum constants**: `validShipmentStatuses` / `shipmentStatuses` and `validCategories` / `validPriorities` / `validStatuses` are defined separately in controllers, validators, models, and client utils.
5. **Detail page fetchers**: `ShipmentDetailPage.jsx` and `ExceptionDetailPage.jsx` duplicate their initial `useEffect` fetch logic in `loadShipment` / `loadData` callbacks.

### 2.4 Inconsistent API Responses & Concurrency Observations

- **User ID field naming**: `authController.js` (`publicUser`) and `userController.js` (`listAgents`) return `id`, whereas populated user subdocuments in `Shipment` and `ShipmentException` return `_id`.
- **Optimistic Concurrency (`Shipment.js`, `ShipmentException.js`)**: Both schemas enable `optimisticConcurrency: true`, but controllers always fetch the latest document from MongoDB immediately before mutating and saving. Stale client edits from an outdated browser tab are not checked against a client-supplied version (`__v`), so `VersionError` only protects against near-simultaneous concurrent writes on the server.
- **CSV Header formatting**: `reportController.js` line 190 formats `csvHeader` manually instead of using `toCsvRow(csvHeader)`.

### 2.5 Dependencies & Scripts

- **Server (`server/package.json`)**: `bcryptjs`, `cors`, `dotenv`, `express`, `express-rate-limit`, `helmet`, `jsonwebtoken`, `mongoose`, `mongodb-memory-server` (dev). All are actively used; no unnecessary dependencies.
- **Client (`client/package.json`)**: `react`, `react-dom`, `react-router-dom`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `postcss`, `autoprefixer`. All are actively used; no unnecessary dependencies.

### 2.6 Missing Test Coverage

- **Backend**:
  - `POST /api/auth/register` HTTP workflow and duplicate email `409` handling.
  - `POST /api/auth/login` valid login cookie issuance and `POST /api/auth/logout` end-to-end `sessionVersion` invalidation.
  - `PATCH /api/shipments/:id`, `GET /api/shipments` search/filter/pagination over HTTP, `GET /api/shipments/:id` error paths (`400`, `404`).
  - `GET /api/exceptions` filtering (`category`, `priority`, `status`, `assignedTo`), `GET /api/exceptions/:id` access control (reporter vs assignee vs unrelated agent), `POST /api/exceptions/:id/status` transition to `closed`.
  - `GET /api/users/agents` RBAC (`admin` `200` vs `agent` `403`).
  - `GET /api/dashboard` and `GET /api/reports` empty dataset behavior.
  - `errorHandler.js` malformed JSON (`400`), `11000` duplicate key, and `500` masking over HTTP.
- **Frontend**:
  - No component, route-guard, or page-level tests exist (current client tests cover `api.js` and pure utility functions only).

---

## 3. Baseline Verification Evidence

| Check | Command | Result | Notes |
|---|---|---|---|
| Server tests | `npm test` | **Passed** (36/36 tests) | Ran `node --test` in `server` |
| Client tests | `npm test` | **Passed** (11/11 tests) | Ran `node --test` in `client` |
| Production build | `npm run build` | **Passed** | Built `client/dist/` in 3.10s (57 modules) |
| Dependency audit | `npm audit` | **Blocked** (exit code 1) | `ENOTFOUND registry.npmjs.org` in offline sandbox |
