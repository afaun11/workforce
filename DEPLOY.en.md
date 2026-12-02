# Deploy — WFM Medika

> Indonesian version: DEPLOY.md

> **Status: stage 0 (skeleton). Not production-ready yet** — see `MIGRATION_STATUS_AND_GO_LIVE.md`. This document is completed in stage 7.

Workforce Management & barcode attendance (absensi) system for the Warehouses of PT Medika Bina Investama (MBI) and PT Medika Akses
Investama (MAI): ID card scan attendance (phone camera / PDA) with a GPS radius, employee (karyawan) and ID card data, leave (cuti), overtime (lembur),
reports.

| Part | Technology |
|---|---|
| Frontend | React 19 + Vite + Tailwind CSS 3.4 |
| Backend | Node.js 24 + Express 5 + Knex (`backend/`) |
| Database | PostgreSQL 16, a single database `wfm_db` |
| Runtime | Docker: `app` image (frontend + API, port 3000) + `db` (PostgreSQL) |

## Runtime layout

```
Internet ── HTTPS ──► reverse proxy / load balancer (TLS here — required, camera & GPS need HTTPS)
                          │  http
                          ▼
                 app :3000 (Express, non-root user "node")
                   ├─ /         -> React (dist/, built inside the image)
                   ├─ /api/*    -> JSON API
                   └─ /health   -> {"status":"ok","db":true}
                          │
                          ▼
                 db :5432 (internal compose network only, NOT exposed to the host)
```

## Persistence (MUST be backed up)

| Volume | Contents |
|---|---|
| `pgdata` | PostgreSQL database |

## Deploy steps

1. `cp .env.default .env` → fill in `PG_PASSWORD` (long random), `EMPLOYEE_INITIAL_PASSWORD`, `TRUST_PROXY` (number of proxies in front of the app, usually `1`), `APP_PORT`.
2. `docker compose up -d --build` — the schema is created automatically from `database/postgres/*.sql` while the DB volume is still empty.
3. Check: `curl http://<host>:<APP_PORT>/health` → `{"status":"ok","db":true}`.

## Initial data (once, when moving from the old application)

The old application's data lives in Supabase + Firestore + Firebase Realtime DB. Two steps — both can be run from
an admin laptop or from the `app` container:

1. **Export (read-only)** — addresses & keys are taken from the old application (archive `..\WFM Medika - arsip legacy\index.html`, not stored in the code):
   ```bash
   cd backend
   LEGACY_SUPABASE_URL=https://<proyek>.supabase.co LEGACY_SUPABASE_KEY=<publishable key> \
   LEGACY_FIREBASE_MBI=<project id MBI> LEGACY_FIREBASE_MAI=<project id MAI> \
   node scripts/export-legacy.js "<folder OUTSIDE the project>"
   ```
2. **Import** into PostgreSQL (single transaction; on failure nothing changes; row counts are checked):
   ```bash
   docker compose run --rm -v "<folder legacy-export-...>:/import" app \
     node scripts/import-legacy.js /import            # --dry-run to test, --replace to overwrite
   ```
   The report `import-report.json` (without passwords) is written in the export folder.

After the import: all users must log in again; accounts still using the default password must set a new password.
The export file contains the old passwords in plain text — keep it safe and delete it once the cutover is finished.

## Cutover day checklist

1. Announce the cutover time; ask all posts to stop scanning in the old application for about 10 minutes (the new application must be online when scanning).
2. Run the **Export** and then the **Import** above (`--dry-run` first, then the real import). Check the numbers in `import-report.json`.
3. Fill in `.env`: `PG_PASSWORD`, `EMPLOYEE_INITIAL_PASSWORD`, `TRUST_PROXY`; `docker compose up -d --build`; check `/health`.
4. Set up HTTPS (required for the phone camera & GPS at scan stations). Test 1 clock-in scan + 1 clock-out scan from a real phone.
5. Log in as Admin MBI & MAI → Pengaturan (Settings): choose the theme; Suara Notifikasi (Notification Sound) if using a custom sound (previously stored per phone).
6. Tell the accounts with the default password (list in MIGRATION_STATUS_AND_GO_LIVE.md) that they must create a new password at login.
7. Once stable: delete the export folder (it contains old plain-text passwords), revoke/rotate the old Supabase & Firebase keys,
   and shut down the old application.

## Environment variables

| Name | Required | Description |
|---|---|---|
| `PG_USER` | yes | PostgreSQL user (used by the `db` and `app` containers) |
| `PG_PASSWORD` | yes | PostgreSQL password, long random |
| `EMPLOYEE_INITIAL_PASSWORD` | yes | initial password for new management accounts (min 8 characters); the account owner must change it at first login |
| `PG_DATABASE` | no | default `wfm_db` |
| `PG_SSL` | no | `true` = verified TLS connection to PostgreSQL (cloud database, e.g. Supabase); empty for the `db` container |
| `PG_SSL_CA` | no | path to a CA file when the PostgreSQL server certificate is not trusted by Node by default |
| `APP_PORT` | no | host port for the app, default `3030` |
| `TRUST_PROXY` | yes in production | number of reverse proxies in front of the app (usually `1`) |
