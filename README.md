# Climatrix / CarbonTrack

CarbonTrack is a React and Express carbon activity tracking application backed by MongoDB. It records organization activity, calculates emissions on the server with dated/versioned factor snapshots, and provides traceable dashboard summaries and exports. The current UI uses the requested white background with a colorful visual structure.

## Current calculation coverage

The only bundled official factor is the India all-grid weighted-average, location-based electricity factor from CEA CO₂ Baseline Database Version 22.0, Table S: **0.675 t CO₂/MWh = 0.675 kg CO₂/kWh**, for FY 2025–26 (2025-04-01 through 2026-03-31). It does not apply to other countries, years, or market-based electricity calculations. Other activities show factor unavailable until an organization has added a sourced factor and a different administrator has approved it. Do not use unsupported categories as zero-emission results.

Gas-component factors use IPCC AR6 100-year GWP checks for CO₂, CH₄, and N₂O. The factor source must be documented, including its version and applicability period. Activity records are marked unverified unless an assurance process has actually set them as verified. Existing prototype records without factor snapshots are retained as legacy records but excluded from supported totals and report exports.

## Repository layout

```text
client/                 React/Vite application
  src/App.jsx           Workspace screens and record entry
  src/Reports.jsx       CSV/XLSX import and CSV/XLSX/PDF report controls
  src/FactorManager.jsx Factor library, version history, proposals, archive
  src/CalculationBreakdown.jsx Per-record calculation trace
  src/api.js            Credentialed API calls and downloads
server/                 Express/Mongoose API
  src/models/            Users, organizations, emissions, factors, imports, audit logs, targets
  src/routes/            Auth, organization/settings, factors, imports, data and reports
  src/utils/             Calculations, factor selection, reporting periods, record identity, audit
  test/                  Node built-in calculation and data utility tests
render.yaml              Render API Blueprint
```

## Local development

Requirements: Node.js 20.19+ (or 22.12+) and npm. MongoDB Atlas or a local MongoDB instance is required for sign-up and database-backed features.

Organization administrators can manage individual team accounts from **Team Management**. Invitations are single-use links that expire after seven days; this repository does not have an email delivery provider configured, so the administrator copies and shares each generated link. Admins and managers can review submitted activity from **Review Queue**. Only approved records contribute to official dashboards and report exports; pending estimates are shown separately. Review approval does not mark activity as independently verified.

1. Copy `server/.env.example` to `server/.env`; set `MONGO_URI`, `MONGO_DB_NAME` (use a dedicated test database for integration checks), and a long random `JWT_SECRET`.
2. Copy `client/.env.example` to `client/.env`; set `VITE_API_URL=http://localhost:5000/api`.
3. Install dependencies with `npm install --prefix server` and `npm install --prefix client`.
4. Start the API with `npm run dev --prefix server` and the frontend with `npm run dev --prefix client` in separate terminals.
5. Open the Vite URL, usually `http://localhost:5173/`. Confirm `http://localhost:5000/api/health` reports `{"status":"ok","database":"connected"}` before using account and data features.

Never place `MONGO_URI` or `JWT_SECRET` in client environment variables or source control. `.env` files are ignored by Git.

## API overview

All endpoints are under `/api`.

| Endpoints | Purpose |
| --- | --- |
| `GET /health` | API and MongoDB health |
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` | Workspace registration and session |
| `GET/PATCH /profile`, `PATCH /organization`, `GET /organization/users`, `PATCH /organization/users/:id/role` | Profile, organization and access management |
| `GET/POST /factors`, `PATCH /factors/:id/review`, `PATCH /factors/:id/archive` | Source factor library and approvals |
| `GET/POST /emissions`, `PUT/DELETE /emissions/:id`, `GET /emissions/:id/calculation` | Activity records and calculation trace |
| `GET /dashboard`, `GET /analytics`, `GET/POST /targets` | Database-derived indicators and goals |
| `GET /reports/summary`, `GET /reports/csv`, `GET /reports/excel`, `GET /reports/pdf` | Report summaries and exports |
| `GET /imports`, `POST /imports/csv`, `POST /imports/xlsx` | Import history and activity imports |
| `GET /audit-logs` | Administrator audit history |
| `GET /team/members`, `PATCH /team/members/:id`, `PATCH /team/members/:id/status`, `GET /team/members/:id/activity` | Organization-scoped team access, departments, activation and user activity |
| `GET/POST /team/invitations`, `POST /team/invitations/:id/resend`, `GET/POST /auth/invitations/:token` | Create/resend and accept single-use team invitations |
| `PATCH /emissions/:id/review` | Approve, return for correction, or reject submitted activity |

Public workspace registration always creates an organization administrator; there is no public super-admin registration. Reset-password email delivery, email verification, a platform super-admin console, and configured invitation email delivery require an email/platform administration service and are not implemented in this repository.

`POST /demo-data` is disabled and returns HTTP 410. Emissions and dashboard queries are organization-scoped. Record duplicates are rejected by a stable identity hash and database unique index.

## Tests and checks

From the repository root, run `npm test` and `npm run build` (if root scripts are present); otherwise run `npm test --prefix server` and `npm run build --prefix client`. The current server tests include the CEA electricity hand calculation, MWh-to-kWh conversion, multi-gas GWP calculations, unsupported-factor failure, input/date validation, fiscal-year boundaries, and duplicate identity normalization.

The server suite includes isolated HTTP integration tests backed by MongoMemoryServer, so auth, role authorization, persistence, API aggregation, import duplicate detection, organization isolation, and report downloads can be checked without connecting to Atlas. Atlas connectivity is still required for the local application and production deployments.

## Deployment guide

### Render API

Create a Render web service from this repository using `render.yaml` (service root `server`). Set `MONGO_URI` and `CLIENT_URL` in Render settings; Render generates `JWT_SECRET`. Set `CLIENT_URL` to the exact Vercel origin. Use Atlas's dedicated database user and allow the Render service's outbound IP ranges in Atlas Network Access. Wait for `/api/health` to return HTTP 200 before deploying the frontend.

### Vercel frontend

Import the Git repository into Vercel with root directory `client`, build command `npm run build`, output directory `dist`, and environment variable `VITE_API_URL` set to the Render API URL ending in `/api`. `client/vercel.json` provides SPA routing. After the first Vercel deployment, add that exact frontend origin to Render's `CLIENT_URL` and redeploy the API.

### Deployment status

No production deployment is claimed by this repository documentation. Deploy only after database connectivity and frontend-to-API behavior are verified.

## Sources

- [CEA India CO₂ Baseline Database reports](https://cea.nic.in/cdm-co2-baseline-view?lang=en), Version 22.0 and supporting user guide.
- [IPCC AR6 Working Group I, Chapter 7](https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-7/), GWP-100 values and methane source distinctions.
- [GHG Protocol Scope 2 Guidance](https://ghgprotocol.org/sites/default/files/standards/Scope%202%20Guidance_Final_Sept26.pdf), location-based and market-based accounting context.
