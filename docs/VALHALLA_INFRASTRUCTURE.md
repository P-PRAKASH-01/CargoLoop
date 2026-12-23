# CargoLoop Route Intelligence — Valhalla Infrastructure Guide

## Overview

CargoLoop's Route Intelligence module (`server/src/modules/route-intelligence/`) integrates with a configurable **Valhalla** routing engine over HTTP.

- **Never** use public demonstration routing servers (such as `valhalla1.openstreetmap.de`) in production.
- **Never** commit `.osm.pbf` extracts, built tile archives, or API keys to Git.

## Environment Variables

Configure these in `.env` (see `.env.example`):

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `VALHALLA_BASE_URL` | Yes (for route preview) | `""` | Base HTTP(S) URL of your Valhalla instance (e.g. `http://127.0.0.1:8002` locally or internal VPC URL in production). |
| `VALHALLA_API_KEY` | No | `""` | Optional bearer token sent server-side in `Authorization: Bearer <key>` if your Valhalla gateway requires authentication. |
| `VALHALLA_TIMEOUT_MS` | No | `5000` | Bounded request timeout in milliseconds (`1000`–`30000`). |

## Local & Staging Setup (Docker)

`docker-compose.yml` includes an optional `valhalla` service under the `routing` profile:

1. Choose a regional OpenStreetMap `.osm.pbf` extract matching your operational region (for example, from Geofabrik):
   - India: `https://download.geofabrik.de/asia/india-latest.osm.pbf`
   - US Midwest (e.g., Illinois): `https://download.geofabrik.de/north-america/us/illinois-latest.osm.pbf`
2. Start Valhalla with `VALHALLA_TILE_URLS` set:
   ```bash
   VALHALLA_TILE_URLS=https://download.geofabrik.de/asia/india-latest.osm.pbf docker compose --profile routing up -d valhalla
   ```
3. Set `VALHALLA_BASE_URL=http://127.0.0.1:8002` in `.env` and restart the CargoLoop server.

## Health & Verification

Once Valhalla finishes building tiles, verify it responds to a `/route` request:
```bash
curl -s -X POST http://127.0.0.1:8002/route \
  -H "Content-Type: application/json" \
  -d '{"locations":[{"lat":19.076,"lon":72.8777},{"lat":18.5204,"lon":73.8567}],"costing":"auto"}'
```
