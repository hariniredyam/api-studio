# API Studio

API Studio is a React/Vite API client with an Express backend and PostgreSQL storage for accounts, saved requests, collections, environments, and request history.

## Prerequisites

- Node.js 20.19+ or 22.12+
- npm
- PostgreSQL

## Install

From the project root in PowerShell:

```powershell
npm.cmd ci
npm.cmd --prefix client ci
npm.cmd --prefix server ci
```

Create `server\.env` from `server\.env.example` and set the PostgreSQL connection values and a strong, unique `JWT_SECRET`. Do not commit `server\.env`.

## Run locally

Start the backend in one PowerShell terminal:

```powershell
npm.cmd --prefix server start
```

Start the frontend in a second terminal:

```powershell
npm.cmd run dev:client
```

Open `http://localhost:5176/`. Vite proxies `/api` requests to the backend at `http://localhost:5000`.

## Verify

Run from the project root:

```powershell
npm.cmd --prefix client run build
npm.cmd --prefix client run lint
node --check server\index.js
node --check server\authentication.js
node --check server\db.js
node --check server\dbSettings.js
```

Backend health endpoints are `http://localhost:5000/`, `http://localhost:5000/api/health`, and `http://localhost:5000/api/db-health`. The root route and `/api/health` check backend availability; `/api/db-health` checks PostgreSQL connectivity.

## Database schema

The backend creates the application tables and applies the required additive schema updates during startup. `server\schema.sql` remains available for manual database setup; startup schema updates do not reassign existing rows to users.
