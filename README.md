# CSA Dashboard

A role-based **Career Services Administration (CSA) Work Tracker** featuring three isolated, responsive dashboards — **Client**, **Intern**, and **Team Lead**.

## Features

### Client Dashboard
- **Progress Overview**: Verified completions, weekly completions, in-progress count, items needing client details, and verified totals.
- **Interactive Analytics**: Applications-per-day bar chart (`7 days`, `30 days`, `90 days`, `All time`) and status breakdown bars.
- **Application Tracking**: Searchable, filterable, and paginated applications table with click-to-inspect details modal and dedicated **Need Details** view.
- **Resume Versions & ATS Scores**: Latest verified ATS score and chronological resume version history.
- **CSV Exports**: One-click summary overview export and filtered list export (with spreadsheet formula-injection protection).

### Intern Dashboard
- **My Assigned Clients**: Real-time client cards and sortable/searchable progress table scoped strictly to currently assigned clients, including work entered by a previous intern.
- **My Work**: Searchable, filterable application log across clients, statuses, and platforms.
- **Add / Edit Application**: Guided entry form (platform restricted to LinkedIn / Indeed / Jobright / Career portal). Work enters the Team Lead queue only when the intern submits it for verification; verified-and-done work locks, editing verified unfinished work sends it back for a fresh check.
- **Waiting for Verification**: Dedicated queue and notification bell tracking submitted, unverified entries, with withdraw.
- **Reports**: Date-range filtering, platform distribution donut chart, application trend chart, client breakdown, and CSV export.

### Team Lead Dashboard
- **Operations Overview**: Unassigned-client alerts, active intern metrics, verification queue preview, and client progress snapshot.
- **Clients & Assignments**: Assign one or more interns per client, remove them individually (takes effect immediately), per-client Done / In Progress / Need Details / Verified counts, and add/edit/delete client resume versions & ATS scores.
- **Verification Queue & Bulk Verify**: Review submitted work, add/edit/move/delete any application, score (ATS 0–100), verify individual or bulk-selected applications, mark `IT'S DONE`, or unverify.
- **Work by Date**: Activity grouped by the date work was done/updated, intern, and client, with Done / In Progress / Need Details / Waiting / Verified breakdown, plus full filterable **CSV Export**.
- **Accounts & System Status**: Single or **Bulk Account Import**, temporary password resets, account activation/deactivation, and live **Google Sheets & Mail integration status**.

### Responsive UI & Security
- **Responsive Design**: Adaptive sidebar navigation with mobile drawer, tablet grid breakpoints, and touch-friendly controls across mobile, tablet, and desktop.
- **Security**: `HttpOnly; SameSite=Strict` session cookies, `scrypt` password hashing, login & password-reset rate limiting, cross-origin write blocking, strict Content Security Policy (`default-src 'self'`), and server-side role/data isolation.

---

## Tech Stack (MERN)

- **M — MongoDB**: Mongoose ODM (`server/db/mongooseStore.js`); users, assignments, sessions, reset tokens, applications, and resumes in six collections. Existing local JSON and Sheets-only modes remain available; MongoDB accounts/auth can also run alongside Google Sheets work rows (`DATA_SOURCE=mongodb`, `WORK_DATA_SOURCE=sheets`).
- **E — Express**: Express 5 API (`server/app.js` + `server/routes/`), session-cookie auth, server-side role/data isolation, CSRF checks, rate limiting, strict CSP.
- **R — React**: React + Vite single-page app in `client/` (auth + Client/Intern/Team Lead dashboards), built to `client/dist` and served by Express in production.
- **N — Node.js**: Node ≥ 20.19 runtime for both API and tooling.

---

## Quick Start (local, VS Code terminal)

Prerequisites: Node.js ≥ 20.19 and MongoDB running locally (or a MongoDB Atlas URI). Easiest MongoDB: `docker compose up -d mongo`.

```bash
git clone https://github.com/ananya-giri/csa-dashboard.git
cd csa-dashboard
cp .env.example .env            # defaults: DATA_SOURCE=mongodb, MONGODB_URI=mongodb://127.0.0.1:27017
npm run install:all             # installs API + React client dependencies
npm run create-teamlead -- "Your Name" you@example.com
npm run build                   # build the React frontend into client/dist
npm start                       # Express serves API + React app
```

Open `http://localhost:3000`, sign in with your Team Lead account, and change the one-time temporary password on first login.

### Development mode (hot reload, two terminals)

```bash
npm run dev          # terminal 1: Express API on http://localhost:3000 (watch mode)
npm run dev:client   # terminal 2: Vite React dev server on http://localhost:5173 (proxies /api to :3000)
```

### Docker (MongoDB + app together)

```bash
docker compose up --build       # app on http://localhost:3000, MongoDB on :27017
docker compose exec app npm run create-teamlead -- "Your Name" you@example.com
```

### Creating Remaining Accounts

- **In the UI**: Sign in as Team Lead → **Accounts** → create individually or click **Bulk Import Accounts** (`Name, email, role`).
- **Via CLI**:
  ```bash
  npm run import-users -- accounts.csv
  ```
  Where `accounts.csv` contains lines formatted as `Full Name,email@example.com,client` (`client`, `intern`, or `teamlead`).

---

## Scripts

| Command | Purpose |
|---|---|
| `npm start` | Start the production server (Express API + built React app) |
| `npm run build` | Build the React frontend (`client/dist`) |
| `npm run dev:client` | Start the Vite React dev server (proxies `/api` to :3000) |
| `npm run install:all` | Install API + client dependencies |
| `npm run dev` | Start in watch mode (`node --watch`) |
| `npm test` | Run the automated test suite |
| `npm run create-teamlead -- "Name" email [password]` | Provision the initial Team Lead account |
| `npm run import-users -- accounts.csv` | Bulk-create accounts from a CSV file |
| `npm run migrate-local-to-mongodb` | Add records from the current local/Sheets source into MongoDB without replacing existing MongoDB records |
| `npm run check-mongodb` | Verify MongoDB connectivity and print collection counts without displaying stored records |
| `npm run reset-password -- email` | Operator password recovery (prints a one-time temporary password) |
| `npm run check-sheet` | Read-only verification of Google Sheets credentials, tabs, and headers |

---

## Configuration (`.env`)

Copy `.env.example` to `.env`:

- `PORT` / `HOST` — Server listen port (`3000`) and host (`127.0.0.1` in dev; defaults to `0.0.0.0` when `NODE_ENV=production`).
- `APP_BASE_URL` — Public URL used in password-reset links (e.g. `https://csa.yourdomain.com`).
- `APP_TIMEZONE` — IANA timezone for weekly counts and daily charts (default `Asia/Kolkata`).
- `TRUST_PROXY` — Set `true` behind a reverse proxy (Render, Railway, Fly, Nginx).
- `DATA_SOURCE` — `local`, `sheets`, or `mongodb`. The checked-in `.env.example` is preconfigured for local MongoDB; if no `.env` is present, the server code falls back to local JSON.
- `WORK_DATA_SOURCE` — optional in MongoDB mode; `mongodb` (default) or `sheets`. Use `sheets` to keep accounts, sessions and assignments in MongoDB while applications/resumes use the Google Tracker.
- `MONGODB_URI` — MongoDB connection string. Keep it in the private `.env`; never commit or share it.
- `MONGODB_DB` — database name (`csa_dashboard` by default).
- `MONGODB_SERVER_SELECTION_TIMEOUT_MS` — connection timeout in milliseconds (default `10000`).
- `MAIL_MODE` — `file` (development only; writes to `DATA_DIR/outbox/emails.log` and does **not** deliver), `webhook` (POSTs `{from,to,subject,text}` to `MAIL_WEBHOOK_URL`), or `resend` (sends via Resend API using `RESEND_API_KEY`). Production requires `webhook` or `resend`, an HTTPS `APP_BASE_URL`, and valid sender/delivery settings; startup fails if these are missing. The Team Lead system card also reports mail status.

---

## Google Sheets Integration

Applications and resume versions can live in your **CSA Work Tracker** Google Sheet while accounts, password hashes, sessions, and assignments remain in private storage. Common tracker headers (`Client Name`, `Job Link`, `ATS`, …), day-first dates, and rows without an `id` are accepted; client/intern cells may hold the account name or e-mail. Use `DATA_SOURCE=sheets` for Sheets work data with local accounts, or `DATA_SOURCE=mongodb` plus `WORK_DATA_SOURCE=sheets` for Sheets work data with MongoDB accounts/auth.

1. Configure a Google Cloud Service Account with the Google Sheets API enabled.
2. Share the CSA Work Tracker spreadsheet with the service account email as **Editor**.
3. Set `DATA_SOURCE=sheets` for local accounts, or keep `DATA_SOURCE=mongodb` and set `WORK_DATA_SOURCE=sheets` for MongoDB accounts. Then set `GOOGLE_SHEET_ID` and credentials in `.env`.
4. Verify tabs and required headers with:
   ```bash
   npm run check-sheet
   ```

See [docs/GOOGLE_SHEETS_SETUP.md](docs/GOOGLE_SHEETS_SETUP.md) for the exact tab names and column schema.

## MongoDB Integration

Set `MONGODB_URI` and `MONGODB_DB` in the private `.env` file. The app creates only non-unique query indexes; MongoDB's built-in `_id` index protects each stored row. No TTL indexes are used, and startup never clears collections. In MongoDB-only mode, all six collections are used: `users`, `applications`, `assignments`, `sessions`, `resets`, and `resumes`. In dual MongoDB + Sheets mode, applications/resumes are stored in Sheets and the other four tables remain in MongoDB.

To move existing data without losing records:

1. Back up `DATA_DIR/store.json` and keep the original `.env` private.
2. Keep `DATA_SOURCE` set to the current source (`local` or `sheets`) and add the MongoDB settings.
3. Run `npm run migrate-local-to-mongodb`. In Sheets mode, the script reads applications and resumes from the configured tabs and account/session data from the local store.
4. The migration inserts only IDs that are absent in MongoDB. If an ID already exists there, MongoDB's version is left unchanged. The script does not edit or delete local files or Google Sheet rows.
5. After the counts look right, change `DATA_SOURCE=mongodb` and start the app.

If the migration stops with a connection or source-read error, fix the configuration and run it again. The import is safe to rerun and never replaces existing MongoDB documents.

---

## Deployment

The repository includes production-ready deployment configs:

- **Health Check**: `GET /api/health` returns `200 { "ok": true, "status": "healthy" }`.
- **Docker**: Build and run with the included `Dockerfile` (mounts persistent storage at `/app/data`).
- **Render**: Deploy directly using the included `render.yaml` blueprint (includes a persistent disk for `DATA_DIR`, health check path, and `NODE_ENV=production`).

> **Important**: In local and Sheets modes, accounts, sessions, and assignments live in `DATA_DIR/store.json`, so attach a persistent disk/volume to `DATA_DIR`. MongoDB mode persists all six tables remotely. Always run behind HTTPS (`NODE_ENV=production` enforces `Secure` cookies and HSTS).

For Windows PowerShell installation, migration, and verification commands, see [docs/MONGODB_SETUP_WINDOWS.md](docs/MONGODB_SETUP_WINDOWS.md).

---

## Automated Tests

```bash
npm test
```

Starts real HTTP server instances against isolated temporary directories and verifies:
- Role isolation across all `client`, `intern`, and `teamlead` endpoints
- Client data scoping, response whitelisting, and 404 parity on foreign IDs
- Intern assignment boundaries, immediate reassignment/removal, and verified-row locking
- Team Lead verification workflow, bulk verification, resume versions, and CSV exports
- Authentication, `HttpOnly; SameSite=Strict` cookies, rate limiting, password policy, single-use/expiring reset tokens, and mailers (`file`, `webhook`, `resend`)
- Google Sheets adapter header mapping, column preservation, and end-to-end `DATA_SOURCE=sheets` mode
- MongoDB config validation, six-collection adapter CRUD/index behavior, and insert-only migration semantics
