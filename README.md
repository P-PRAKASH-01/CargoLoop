# CargoLoop

CargoLoop is a logistics operations platform for shipment tracking and exception management.

## Requirements

- Node.js 20 or later
- npm 10 or later
- MongoDB local instance or MongoDB Atlas

## Setup

```powershell
npm install
Copy-Item .env.example server\.env
```

Set `MONGODB_URI` and a long, random `JWT_SECRET` in `server/.env`, then run:

```powershell
npm run dev
```

The API is available at `http://localhost:5000`; the web client is at `http://localhost:5173`.
The browser uses an `HttpOnly`, `SameSite=Strict` session cookie, so deploy the
client and API on the same site. Sessions expire after one hour; signing out
invalidates all active sessions for that account.

Public registration creates an operations agent account. To bootstrap the first
administrator, set `ADMIN_NAME`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` of
at least 12 characters in `server/.env`, then run:

```powershell
npm run seed:admin --workspace server
```

The seed command creates an administrator only if that email is unused; it will
not promote an existing operations account.

## Scripts

- `npm run dev` starts the server and client.
- `npm test` runs both workspace test suites.
- `npm run build` builds the client for production.
