# Security Rules — DO NOT REMOVE

WFM Medika (Workforce Management Gudang MBI & MAI) is being rewritten from a single 30k-line HTML file
(`legacy/index.html`) into React + Node.js/Express + PostgreSQL + Docker, starting 2026-11-15. ALL code changes
MUST follow these rules — every session, every feature, every bug fix. Migration status: `STATUS_MIGRASI_DAN_GO_LIVE.md`.

## Architecture context

- **Reference app:** `legacy/index.html` (moved OUT of the project on 2026-11-15 to
  `D:\Projek WEB (Migrasi)\WFM Medika - arsip legacy\index.html`) = the original app (HTML + Tailwind CDN + ~25.8k lines of inline JS,
  data in Supabase + Firestore + Google Sheets + localStorage). It is the behavioural and visual source of truth.
  - Port its screens/logic into React components; keep the look identical (same Tailwind v3 class names, same
    texts in Indonesian). Compare side by side in a browser before marking a screen done.
  - **WARNING:** opening `legacy/index.html` in a browser talks to PRODUCTION Supabase/Firestore and writes to
    Firestore (`users/*`, `_metadata/master_snapshot`, `live_signal`). Use an isolated browser profile, do not
    log in with real accounts or press save buttons there. Never copy its Supabase/Firebase keys, Apps Script
    URLs or default passwords into the new code.
  - `legacy/` is already outside the project (deploy gate requirement); keep it out. `.dockerignore` still lists it.
- An earlier attempt (Gemini) only wrapped the legacy HTML in React; it is archived OUTSIDE the project in
  `D:\Projek WEB (Migrasi)\WFM Medika - arsip gemini\`. Never copy patterns from it. Data files (employee JSON,
  exports) live in `D:\Projek WEB (Migrasi)\WFM Medika - arsip data\` — never put data files in the project.
- Frontend: React 19 + Vite, plain JS/JSX (`src/`), Tailwind CSS **v3.4** (same as the legacy CDN — do not
  upgrade to v4, class semantics differ), lucide-react icons, self-hosted fonts (@fontsource). No CDN scripts
  (CSP `script-src 'self'`).
  - `src/index.css` = the legacy `<style>` block copied VERBATIM; it targets legacy IDs/classes, so components must
    keep the same `id`/`className` as the legacy markup (copy markup, convert to JSX, keep classes 1:1).
  - `src/context/SessionContext.jsx` (session, 45-min inactivity logout, keep-alive), `src/lib/api.js` (fetch +
    Bearer token, 401 -> logout), `src/lib/navigation.js` (port of `applyRolePermissions`/`switchView`: menu
    visibility, default view, "Akses Ditolak" rules), `src/lib/ui.js` (theme/font), `src/components/layout/AppShell.jsx`.
  - Static files in `public/` are grouped: `images/` (favicon `logo-web.png`, logos), `audio/` (official scan sounds),
    `docs/` (user manual .doc); `version.json` stays at the root (backend no-cache rule). Never name a folder `assets/`
    (Vite's hashed build output, cached immutable). Update the URL in code when moving a file.
  - No URL router (legacy is one page; `view` state in `App.jsx`). All legacy screens are ported (stages 2-7).
  - `index.html` has NO doctype ON PURPOSE: the legacy file renders in QUIRKS mode (stray BOM before its doctype) and
    its whole look is tuned to it. Do not add `<!doctype html>` back.
  - Legacy hides panels/cards with class `hidden`, which Tailwind `space-y-*` still counts. When a legacy element is
    conditionally rendered in React inside a `space-y-*` parent, keep a hidden sibling (`<div className="hidden" />`)
    so margins match. Modals/toasts that are direct children of `<body>` in legacy render via `components/BodyPortal.jsx`.
  - `#view-settings` and `#view-permissions` sit OUTSIDE the `max-w-7xl` wrapper in legacy (direct children of `<main>`);
    `AppShell` renders them that way (`OUTSIDE_CONTAINER`).
  - Legacy Tailwind CDN lets a class ADDED LATER by JS win over an existing one of the same utility (e.g. `lg:col-span-7`
    added next to `lg:col-span-8`); the compiled build sorts by value instead. Render only the effective class.
  - Visual parity check: open `legacy/index.html` with an init script that blocks every non-`file:` fetch/XHR (so it
    never touches production), compare screenshots + computed styles with the new build (see STATUS_MIGRASI_DAN_GO_LIVE.md tahap 2).
- Backend: Node.js + Express 5 + Knex/pg under `backend/` (own `package.json`).
  - `backend/src/app.js` — security headers, same-host CORS, `/health`, static React + SPA fallback.
  - `backend/src/api.js` — all endpoints under `/api/*` (JSON). Response shape `{ ok: true, ... }` /
    `{ ok: false, error }`.
  - `backend/src/config.js` — env, Knex (`getDb()`), type parsers (dates as `YYYY-MM-DD[ HH:MM:SS]` WIB text).
  - `backend/src/http.js` (HttpError/ValidationError/errorHandler), `security_log.js`, `rate_limit.js`.
  - `backend/src/auth.js` — login (port of legacy `handleLogin`, hardened), scanner login, sessions,
    middleware `authenticate`, `requirePasswordChanged`, `blockScanner`, `requirePermission(...)`,
    `requestWarehouse(req, wh)` (every data endpoint must scope by warehouse through it).
  - `backend/src/permissions.js` — the 31 `perm_*` keys + role defaults (port of `PERMISSION_DEFINITIONS`,
    `getDefaultPermissions`, `hasPermission`, `canAccessMultiWarehouse`). Always check with `hasPermission(req.user,…)`
    — `req.user` already has the login overrides (admin locked to own warehouse).
  - `backend/src/attendance.js` — scan attendance (port of `processAttendanceScan`): card matching, GPS rule
    (`gpsRequired`/`checkGps`), session rules, late rule; runs in a transaction with `pg_advisory_xact_lock` per
    (warehouse, NIK); uses SERVER time. `attendance.user_nik` is always stored UPPERCASE. Scan results are
    returned as `{ kind: success|warning|error, title, subtitle, ... }` (HTTP 200) — business outcomes are not
    HTTP errors. Tests: `test/attendance.test.js` (backend tests run sequentially; all share DB `wfm_test`).
  - `backend/src/requests.js` — leaves & overtime (port of `updateLeaveStatus`/`updateOvertimeStatusAndLock`,
    `calculateOvertimeNominal`): 2-step approval, approver text + wage computed server-side, row lock `FOR UPDATE`.
  - `backend/src/reports.js` — dashboard summary + report data (records, matrix, work hours) and attendance admin
    (manual input / correction / delete; one row per NIK per day -> 409). Report math (matrix identity matching,
    duration/Miss Scan, work hours) runs in the browser: `src/lib/attendanceInfo.js`, `src/lib/matrix.js`.
  - `backend/src/settings.js` — own profile (`PUT /api/account/profile`), system theme (`PUT /api/ui-settings`, Admin/
    Manager), custom notification sounds stored in `app_settings` (all scanner phones load them via `GET /api/sound-settings`).
  - `backend/src/accounts.js` — permission editor (`/api/permissions/*`): only allowed warehouses, no scanner accounts,
    non-admins cannot grant permissions they lack nor edit Admin/Manager, granting multi-warehouse needs a multi-warehouse
    editor; accounts that get permissions without a password receive `EMPLOYEE_INITIAL_PASSWORD` + must change it.
  - `backend/scripts/export-legacy.js` (read-only copy of Supabase/Firestore/RTDB to JSON, keys via env, output
    must be OUTSIDE the project) → `import-legacy.js` (one transaction) using `scripts/legacy/normalize.js`
    (port of `sanitizeAttendanceDatabase`/`mergeAttendanceArrays`; covered by `test/normalize.test.js`).
- Database: PostgreSQL 16, database `wfm_db`. Schema = `database/postgres/NNN_*.sql` (idempotent, run in order by
  the postgres image on an empty volume, otherwise manually). **The server never runs CREATE/ALTER.**
- **Single data store = PostgreSQL** (owner decision 2026-11-15). Do NOT re-add Supabase, Firestore, Google
  Sheets (read or webhook), GitHub backup, or localStorage as a data store. localStorage is allowed only for UI
  preferences (theme, font, sidebar state, sound choice) and the session token.
- Time columns are `timestamptz(3)`; the API returns them as ISO UTC strings (`2026-11-13T07:57:44.000Z`), exactly
  the format the legacy app stored. `date` columns are the **WIB** calendar date (legacy `getLocalDateString`).
  Session TimeZone=Asia/Jakarta, container TZ=Asia/Jakarta.
- Attendance = ONE row per (warehouse, NIK, date) (unique index), like the legacy app after its dedup.
- Next schema change = new file `database/postgres/002_*.sql` (idempotent). Tests create/refresh DB `wfm_test`.
- Local dev: `npm run dev:db` (PostgreSQL 127.0.0.1:5435 + Adminer :8084, `docker/docker-compose.yml`), then
  `npm run dev` (Vite HTTPS :5175 with a self-signed cert so phone camera/GPS work on the LAN, `DEV_HTTP=1` for HTTP;
  API :3005; Vite proxies `/api` and `/health`). Production shape: root
  `docker-compose.yml` (`app` + `db`, app on host port 3030, see `DEPLOY.md`).
- Warehouses: `MBI`, `MAI`. Roles (from legacy): superadmin, admin, manager, supervisor, coordinator, scanner,
  staff. **Role/permission checks are enforced server-side**; the React UI only hides what the server forbids.

## Mandatory Security Rules

### Secrets & Credentials
- NEVER hardcode API keys, passwords, tokens, or DB credentials. Read them with `env()` / `process.env`.
- `.env` files: root `.env` (docker compose), `backend/.env` (local Node), `docker/.env` (dev PostgreSQL).
  All gitignored and in `.dockerignore`. Add every new variable to the matching template (`.env.default` root,
  `.env.example` in `backend/` and `docker/`) with a placeholder, and to `app.manifest.yaml` + `DEPLOY.md`.

### Authentication & sessions
- Login = NIK/username + password, like the legacy app (approved exception, no Google login). Passwords are
  stored with bcrypt only — legacy plaintext passwords are hashed during import, never stored as-is.
- **Approved exception:** the "Scanner MBI / Scanner MAI" quick buttons log in the dedicated scanner account
  WITHOUT a password, exactly like the legacy app. That session may ONLY use the attendance-scan endpoints
  (role `scanner`); it must never reach employee, leave, overtime, report, settings or permission endpoints.
- Login is rate-limited with `FailureLimiter`; generic failure message; failures logged via `securityLog()`.
- Session tokens: CSPRNG, stored in the DB only as SHA-256; 45 min idle (legacy) / 12 h absolute.
- NEVER re-add the legacy backdoors: universal admin passwords (`password123`, `admin123`, `adminmbi123`…),
  password-less `admin`/`manager` keyword login, or partial-name matching that picks an arbitrary user.
- Accounts imported with a default/empty password have `must_change_password = true`; every data router must use
  `requirePasswordChanged`. New passwords: min 8 chars, not a known default.

### Backend authorization
- Every non-public endpoint authenticates first, then checks role/warehouse/permission as the first lines of the
  handler. Deny by default. A user may only touch data of warehouses they are allowed to see.
- Never trust actor/ownership fields from the client (`approved_by`, `created_by`, warehouse of the actor ...) —
  derive them from the session user.

### Database Queries
- ALWAYS parameterized (`?` bindings via `db.raw(sql, bindings)`) or the Knex builder — never interpolate input.
  Prefer the Knex builder for INSERT/UPDATE/DELETE (the deploy gate's SQL-compat check flags interpolated SQL).
  Use `CURRENT_TIMESTAMP`, not `now()`.
- Multi-row/multi-table writes go through a Knex transaction.

### Input Validation
- Validate all input server-side (type, length, allowed values, dates). React validation is UX only.

### Output Encoding
- Use React's default JSX rendering. Never `dangerouslySetInnerHTML` (the legacy app built HTML strings — port
  them to JSX, do not inject them). If ever unavoidable, sanitize with DOMPurify.

### CORS
- `sameHostCors` in `app.js` reflects `Access-Control-Allow-Origin` only for same-host origins. Never `*`.

### Error Handling & Logging
- Never send stack traces / SQL / raw exception messages to the client — throw `HttpError`/`ValidationError`.
- Security events go through `securityLog()` (401/403/429 logged centrally). Never log passwords, tokens, or raw
  NIK/PII — use `idFingerprint()`.

### Communication
- HTTPS for every external call (none planned). Camera scanning + GPS require HTTPS in production.

## Standard Stack Rules (halodoc-vibe-coding)
This app is on the Halodoc standard stack so Tech can deploy it with zero rework. Keep this shape:
- Backend Node + Express in `backend/`, served together with the built frontend from ONE Docker image.
- NEVER write PHP. Keep `GET /health` public (Docker HEALTHCHECK + Tech's deploy engine).
- Keep `Dockerfile`, `docker-compose.yml`, `app.manifest.yaml`, `.env.default`, `.gitignore` in sync with any new
  service, port, env var, or schema file.
- Never commit/ship `node_modules`, `dist`, `.env`, data dumps, `legacy/`.
- **Approved exceptions** (owner decisions, recorded in `app.manifest.yaml`): React instead of Vue; PostgreSQL
  instead of SQLite/MySQL; SQL schema files instead of Knex migrations; NIK + password login instead of Google
  login (no `SETUP_LOGIN.md`); password-less scanner quick login; frontend source at the root (`src/`).
- Same pattern as sibling projects `D:\Projek WEB (Migrasi)\NIE Monitoring` and `...\PBF Inbound HUB`.

## Project Files
- `STATUS_MIGRASI_DAN_GO_LIVE.md` — migration status per stage (update it at the end of every stage).
- `DEPLOY.md`, `app.manifest.yaml`, `.env.default` — deploy handoff for Tech.
- `SECURITY_CHECKLIST.md` — current controls.

## Before Committing / Packaging
```
npm run lint
npm run test:backend
py -3 "C:\Users\hp\.claude\skills\halodoc-vibe-coding\scripts\security_scan.py" "d:\Projek WEB (Migrasi)\WFM Medika"
py -3 "C:\Users\hp\.claude\skills\halodoc-vibe-coding\scripts\package_app.py" "d:\Projek WEB (Migrasi)\WFM Medika"
```
(`package_app.py` = deploy gate + zip for Tech; set PYTHONIOENCODING=utf-8 on Windows. It will fail while
`legacy/` is still inside the project — expected until stage 7.)
