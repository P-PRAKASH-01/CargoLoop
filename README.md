# CargoLoop

CargoLoop is a logistics operations platform for shipment tracking and exception management.
Administrators manage shipments and assignments; operations agents track milestones and work
on their assigned exceptions.

## Features

- Role-based registration and sign-in. Public registration creates an operations agent.
- Shipment creation, search, editing, tracking milestones, and status history.
- Exception reporting, agent assignment, investigation notes, and resolution history.
- Live dashboard metrics, exception and shipment reports, and CSV export.
- Server-side validation and authorization, with record history retained for auditability.

## Requirements

- Node.js 20 or later
- npm 10 or later
- MongoDB local instance or MongoDB Atlas

## Setup

```powershell
npm install
Copy-Item .env.example server\.env
```

Edit `server/.env` and set `MONGODB_URI` to a reachable MongoDB database and
`JWT_SECRET` to a long, random secret. `PORT` defaults to `5000`; `CLIENT_URL`
must match the browser application's origin.

To create the first administrator, set `ADMIN_NAME`, `ADMIN_EMAIL`, and a unique
`ADMIN_PASSWORD` of at least 12 characters in `server/.env`, then run:

```powershell
npm run seed:admin --workspace server
```

The seed command creates an administrator only if that email is unused; it will
not promote an existing operations account.

## Development and verification

```powershell
npm run dev
```

The API is available at `http://localhost:5000` and the Vite client at
`http://localhost:5173`. Vite proxies `/api` requests to the local server.

Run the automated server and client tests, or build the production client, with:

```powershell
npm test
npm run build
```

The test suites use Node's built-in test runner and do not require a MongoDB
instance. Start the server against MongoDB separately to exercise persistence
and database-backed workflows.

## API overview

- `/api/auth`: register, log in, inspect the current user, and log out.
- `/api/shipments`: search and view shipments; administrators can create and edit,
  and authorized users can add tracking milestones.
- `/api/exceptions`: report and view exceptions, add investigation notes, and
  update resolution status; administrators can assign agents.
- `/api/dashboard` and `/api/reports`: authenticated operational metrics, report
  breakdowns, and exception CSV export.
- `/api/users/agents`: administrator-only agent directory for assignments.

## Sessions and deployment

The browser session uses an `HttpOnly`, `SameSite=Strict` cookie, so deploy the
client and API on the same site. Serve production traffic over HTTPS; the cookie
is marked `Secure` when `NODE_ENV=production`. Sessions expire after one hour,
and signing out invalidates all active sessions for that account.
