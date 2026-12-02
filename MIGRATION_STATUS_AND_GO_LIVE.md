# Status Notes — WFM Medika (migration of `legacy/index.html` → React + Node.js + PostgreSQL + Docker)

> Indonesian version: STATUS_MIGRASI_DAN_GO_LIVE.md

Last updated: 15 November 2026

## Background

- The old application = a single `legacy/index.html` file (± 30,000 lines: HTML + Tailwind CDN + ± 25,800 lines of JavaScript).
  Data is scattered across Supabase, Firestore (2 projects), Google Sheets, GitHub, and browser localStorage.
- The previous migration attempt (Gemini) merely wrapped the old HTML inside React; its backend and PostgreSQL
  were never used by the application. It has been archived to `..\WFM Medika - arsip gemini\`.

## Owner decisions (15 Nov 2026)

| Topic | Decision |
|---|---|
| Data storage | PostgreSQL only. Supabase, Firestore, localStorage (as data) are abandoned |
| Google Sheets (reading "RECORD ABSEN" + Apps Script webhook) | Removed |
| GitHub/Cloud page (backup to repo) | Removed, replaced by PostgreSQL database backups |
| Login | Same as the old application: NIK + password; 1-click Scanner MBI/MAI buttons without a password |
| Frontend | React 19 + Vite + Tailwind v3.4 (same as the old CDN, so the look is identical) |

## Stages

| Stage | Content | Status |
|---|---|---|
| 0 | Archive the Gemini result, project skeleton (backend/, database/, docker/, Docker, documents) | ✅ Done 15 Nov 2026 |
| 1 | PostgreSQL schema, data import from Supabase/Firestore (read-only), login API & access rights | ✅ Done 15 Nov 2026 |
| 2 | React: layout, theme, login, per-role navigation | ✅ Done 15 Nov 2026 |
| 3 | Scanner attendance (phone camera, PDA/barcode gun, GPS radius, sound) | ✅ Done 15 Nov 2026 (camera needs testing on a real phone) |
| 4 | Employees, Excel import, ID Card (single download & ZIP) | ✅ Done 15 Nov 2026 |
| 5 | Leave, Overtime, approval flow | ✅ Done 15 Nov 2026 |
| 6 | Dashboard, Reports/Matrix, Excel/Word export | ✅ Done 15 Nov 2026 |
| 7 | Settings, `legacy/` removed from the project, `package_app.py` deploy gate, cutover document | ✅ Done 15 Nov 2026 |

Working rule: one stage per session; every screen is compared side by side with `legacy/index.html` in the browser.

## Stage 0 results (15 Nov 2026)

- The Gemini Docker containers (`wfm_medika_app`, `wfm_postgres_db`) were stopped; the `wfmmedika_pgdata` volume was left
  in place (it may be deleted later: `docker volume rm wfmmedika_pgdata`).
- Moved to `..\WFM Medika - arsip gemini\`: src/, server.cjs, db.cjs, schema.sql, Dockerfile, docker-compose.yml,
  *.bat, README.md, dist/, scripts/, tsconfig*, vite.config.ts, public/js/, public/data/seedData.js, etc.
- `data/all_employees.json` (183 employees + passwords) → `..\WFM Medika - arsip data\`.
- `public/index.html` (the original application) → `legacy/index.html` (+ copies of the logo & sounds so it looks the same when opened).
- New skeleton: React (Vite, Tailwind 3.4, local fonts), Express 5 + Knex/pg backend (security headers, same-host CORS,
  `/health`, error handler, security log, rate limiter), dev PostgreSQL, production Docker.
- Verification: 5/5 backend tests, lint clean, Vite build OK, `npm run dev` + `/health` OK, Docker image healthy.

## Stage 1 results (15 Nov 2026)

### Data sources of the old application (turned out to be 5 places)
| Source | Content | Readable |
|---|---|---|
| Supabase | wfm_users 185, wfm_attendance 9,051, wfm_leaves 17, wfm_overtime 20 | ✅ (official source of the old application) |
| Firestore MBI / MAI | users, presensi (attendance) (1,245 / 850), cuti (leave), lembur (overtime), `_metadata` (GPS, inactive NIKs, tombstones) | ✅ |
| Realtime DB MAI | old MAI copy + 363 attendance records imported from Google Sheet + tombstones | ✅ |
| Realtime DB MBI | `wfm_database` | ❌ locked (401) — `wfm_audio` is readable |
| Audio (Realtime DB) | success/failure sounds = the same files as `public/audio/suara absen-*.mpeg` | ✅ (no need to import) |

Raw copy: `..\WFM Medika - arsip data\legacy-export-20261115-1507\` (+ `import-report.json`).

### Import results into PostgreSQL (dev)
| Data | Count | Notes |
|---|---|---|
| Employees | 183 | 185 rows − 2 duplicate NIK `MBI26-127`; 8 inactive |
| Attendance | 3,954 days (MBI 3,101, MAI 853) | 10,500+ raw rows → 1 row per employee per day, logic = the old `sanitizeAttendanceDatabase` |
| Leave / Overtime | 17 / 20 | from Supabase |
| GPS points | MBI −6.263295, 106.877066 r 30 m · MAI −6.217808, 106.889398 r 100 m | |

Why attendance shrank: 2,947 of the 3,944 (employee, date) combinations in Supabase have duplicate rows — pairs of
"real scan" + "Google Sheet import" (`-gs-`) with the same check-in time. The old application merged them at display time;
now they are merged once at import. 185 sessions with the note "Selesai Otomatis" (Auto-Completed) become Miss Scan (old rule).

### Login & access rights (API)
- `POST /api/auth/login`, `/api/auth/scanner-login`, `GET /api/auth/me`, `/logout`, `/change-password`,
  `/switch-warehouse`. 31 `perm_*` permissions + role defaults = port of `getDefaultPermissions`/`hasPermission`.
- Same as the old application: NIK/name/barcode/email/phone, keywords `admin`/`manager`/`absen`, scanner without password,
  pure staff cannot log in, admins are locked to their own warehouse, managers/multi-warehouse accounts can switch warehouse, 45-minute session.
- **Tightened (security):** the universal admin passwords are gone (`password123`, `admin123`, `adminmbi123`);
  partial-name account search was removed (it used to be able to pick the wrong person); generic failure messages; login
  attempt limit; new passwords minimum 8 characters (was 6) and may not be the default password.
- **18 accounts still use the default password** (`medika123` / `adminmai123`) → they can still log in with it, then
  MUST change it on first login: MAI26-046..051, ADM-MAI, MBI26-006, -008, -009, -010, -011, -121..125, MGR001.

### ⚠️ Owner decisions needed
1. **4 leave requests + 15 overtime requests exist only in Firestore** (pending status, created 9–12 Nov, never made it into Supabase;
   including 8 overtime requests for MBI26-030 on 1 Nov created back-to-back within 30 seconds). They are currently NOT imported. The full list is
   in `import-report.json`. If needed: `node scripts/import-legacy.js <folder> --replace --include-firestore-only-requests`.
2. **MAI GPS radius**: Realtime DB 14 Nov = 100 m, Firestore 13 Nov = 30 m. 100 m (the latest) is used. Please confirm which is correct.

## Stage 2 results (15 Nov 2026)

- Login screen, mandatory change-password modal, header, sidebar (collapsible), mobile slide-out menu, mobile bottom navigation,
  warehouse switcher, colour theme (navy/emerald/indigo) & font — markup + classes copied from `legacy/index.html`;
  the old CSS was copied IN FULL into `src/index.css` (same IDs/classes: `#app-sidebar`, `.sidebar-link`, `.is-scanner-mode`, ...).
- Per-role menu rules = port of `applyRolePermissions()` + `switchView()` (`src/lib/navigation.js`).
- The content of each menu is still a temporary screen (original title + "moved in stage N").

### Verification method (side by side in the browser, 1400×800 and phone 390 px)
`legacy/index.html` is opened OFFLINE (all outgoing fetch/XHR is blocked via an initial script → it does not touch
production Supabase/Firestore; it runs with the built-in seed data). The new version = production build with the test database `wfm_test`.
| Check | Result |
|---|---|
| Login (desktop) | identical |
| Admin shell: header, badge, sidebar, theme colours | identical — computed style (font, size, colour, padding, radius, shadow) of 17 elements the same |
| MAI scanner mode | identical (MAI logo, no sidebar / Profile / bottom navigation) |
| Phone: bottom navigation & slide-out menu | identical |
| Menus per role (supervisor, coordinator, manager) | menu list, navbar text, first screen EXACTLY the same |
| Browser console | no errors / CSP violations |

INTENTIONAL differences:
- The "Supabase: 24/7 Online" / Cloud Sync button and the "Database Cloud 24/7" menu were removed (owner's decision).
- The old application has a 24 px white strip above the page — caused by a stray BOM character (U+FEFF) at the start of `<body>`
  (a file-encoding artefact); it is not replicated.
- The old application's mobile header is cut off (the Logout button shrinks to "L") because of the Supabase button; the new version fits.
- Change-password modal: minimum 8 characters (was 6) + "Batal & Logout" (Cancel & Logout) button; the "Password Saat Ini" (Current Password) field only
  appears if the page was reloaded before the password was changed.
- The "Suara Notif" (Notification Sound) button still shows a notice (the sound settings move in stage 7).

## Stage 3 results (15 Nov 2026)

- Absensi Barcode (Barcode Attendance) screen: phone camera (html5-qrcode 2.3.8, QR), External Scanner PDA/Barcode Gun (auto-submit,
  detection of physical device vs manual typing), Absen Masuk/Keluar (Check-in/Check-out), scan result toast, success/failure sound (+ optional TTS),
  "Absen Berhasil Tercatat" (Attendance Successfully Recorded) card, Today's Scan History — markup from `legacy/index.html`.
- All attendance rules moved to the SERVER (`backend/src/attendance.js`, port of `processAttendanceScan`) and use
  SERVER TIME (previously the phone's clock). One employee is locked per scan so two stations do not record duplicates.
- Rules kept exactly: card matching (NIK, space/dash, `NIK|Name`, JSON, URL `?nik=`, name, unique suffix),
  inactive rejected, different warehouse rejected, late = minute 1–30 of each hour, duplicate check-in scan, "Shift Hari Ini
  Sudah Selesai" (Today's Shift Already Finished), check-out < 1 minute rejected, session > 18 hours = Miss Scan, overnight night shift, GPS radius + 10 m;
  GPS is not checked for the camera of Scanner/Admin accounts, mandatory for PDA (except Admin test); GPS cache of 2 minutes only
  for positions inside the radius.
- Endpoints: `GET /api/attendance/scan-config`, `POST /api/attendance/scan`, `GET /api/attendance/today`.
- Tests: 11 automated attendance tests (total 46/46). Side by side in the browser vs the old application (offline): screen appearance (computed style the same), PDA mode, history table, toast; scenarios check-in / duplicate check-in / check-out < 1 minute / unregistered card / manual typing / outside radius (distance 813 m the same) → result text IDENTICAL.

Cannot yet be tested automatically: **real camera scanning** (needs a phone + camera permission + HTTPS). Test on a phone once
an HTTPS address exists (or on a laptop via http://localhost).

Intentional differences:
- Attendance time = server time (WIB), not the phone's time.
- Rare case: check-in before 06:00 without check-out, then check-in again > 18 hours later on the SAME DATE → the old application
  created a second row and then merged them (the second check-in time was lost); now it is rejected with the message
  "Presensi Hari Ini Sudah Tercatat" (Today's Attendance Already Recorded) (Miss Scan) so the Admin can correct it.
- Offline queue (outbox) & Supabase/Firestore sync removed — the phone must be online when scanning.
- Admin's custom sound (Sound Settings) comes in stage 7; for now the official `suara absen-*.mpeg` files are used.

## Stage 4 results (15 Nov 2026)

- **Data Karyawan** (Employee Data) screen (table, search, status filter, bulk select, activate/deactivate, delete, clean up ghosts, reset),
  Add/Edit modal, **Excel Upload/Download + Template**, **Kartu ID** (ID Card) screen (preview, HD PNG, print, ZIP of all,
  A4 sheet), warehouse GPS settings (radius; official point locked). Backend `backend/src/employees.js`, 55/55 tests.
- Side-by-side verification (legacy offline vs new build, 127 seed employees): 127 table rows identical (text), HD card PNG
  0 pixels different, QR readable. Pixel difference per screen: employees 0.5% · phone 0.02% · add/edit modal 0.01% ·
  GPS modal 0.4% · Attendance 0.5% — the remainder is only the parts that were deliberately removed (Supabase button, Database Cloud menu) and
  header text from test data. Functional tests: export 127 rows → re-import (127 updated, 0 new, 0 deleted), template
  (same columns as legacy), PNG, ZIP of 127 cards, single & A4 print of 127 cards, no console errors.
- **Quirks mode (decision 15 Nov):** `legacy/index.html` starts with two BOMs, the second character falls before `<!DOCTYPE>`
  so the browser uses QUIRKS mode (also the origin of the 24px strip). The entire old appearance was tuned in that mode, so
  the new `index.html` INTENTIONALLY has no doctype (identical rendering; with a doctype, small text lines are ±1px taller).
- Found & fixed during verification:
  - Hidden legacy panels (class `hidden`) are still counted by Tailwind's `space-y-*` selectors → non-dashboard screens
    get a 24px top margin, the Attendance camera heading 16px. Replicated with hidden sibling elements (`AppShell`,
    `AttendanceView`).
  - Attendance modals & toasts are now rendered into `<body>` via `src/components/BodyPortal.jsx` (like legacy).
  - The initial password of new management accounts is no longer in code: env `EMPLOYEE_INITIAL_PASSWORD` (must be changed on login).
- Intentional differences: legacy's broken-encoding text (`â€"`, `Å“â€œ`) is written correctly (`×`, `✓`); QR generated locally
  (legacy calls api.qrserver.com); GPS coordinates are shown read-only as "official point locked" (legacy: looks editable
  but the input is ignored — the point is always locked to the official point).

## Stage 5 results (15 Nov 2026)

- **Form Pengajuan** (Request Form) (sick/leave: search & select employee, tabs All/Leave/Sick/Needs Review, search) and
  **Input & Persetujuan Lembur** (Overtime Input & Approval) (bulk-select grid, wage estimate, reason + manual, status/date filter) — markup
  from `legacy/index.html`. Backend `backend/src/requests.js`, endpoints `/api/leaves`, `/api/overtime`,
  `/api/{leaves|overtime}/:id/decision`. 59/59 tests (4 new tests: wage formula, 2-stage flow, Direct Approval, reject,
  validation, access rights, warehouse isolation).
- Rules kept exactly: pending (Waiting for SPV) → pending_manager (Waiting for Manager) → approved; the Manager may
  "Setujui Langsung" (Approve Directly) (SPV recorded as "Disetujui Langsung (MANAGER)"); approver text `NAME (ROLE)`; result messages the same
  as the old alerts. Wages: Working Day ≥ 5 hours minus 1 hour break, 4 hours = Rp 125,000 (pro-rata), Holiday flat
  Rp 120,000, crossing midnight counted. Admin can still approve (admin default permission = all, as in legacy).
- **Tightened (server):** approver name & wage amount are computed by the server (not from the client); the employee must exist & be active
  in the session warehouse; leave end date may not be before the start date; Reject only for requests that are still
  waiting (SPV only "Menunggu SPV" (Waiting for SPV)) — legacy could technically reject already-approved ones via the console; decisions
  are locked per row (`FOR UPDATE`) so two approvers do not collide.
- Side-by-side verification (same test data in both versions: 4 leave + 4 overtime requests of all statuses): pixel difference leave 0.5%,
  overtime 0.5%, overtime table 0.6%, phone 0.03% — the remainder is the deliberately changed header/sidebar & font antialiasing.
  Functional tests in the browser: submit leave, Direct Approval, wage estimate changes when hours change, alert "select at least 1" & "manual
  reason", submit for 2 employees (Rp 343,750), Reject, status filter, hide-form button — no console errors.
- Found during verification: the legacy Tailwind CDN lets classes added later by JS win
  (`lg:col-span-7` next to `lg:col-span-8`); a regular build does not → React applies only the effective classes.
- Legacy behaviour deliberately replicated: after submitting leave there is no message (only the reason is cleared); searching in the overtime grid
  clears the checkmarks; the overtime form button toggles text "Buka Filter"/"Sembunyikan Filter" (Open Filter/Hide Filter); the overtime filter dates
  only apply when the Filter Data button / search / status change is used. Overtime Excel export & the leave/overtime report tables = stage 6.

## Stage 6 results (15 Nov 2026)

- **6a Dashboard ✅**: `DashboardView.jsx` + `GET /api/dashboard` (`backend/src/reports.js`, port of
  `refreshAllDashboardData`). The queue cards open Leave/Sick (selected tab) or Overtime (status Needs Review, empty
  date) and then scroll to the table (`navigateToPendingApproval`). Pixel difference 0.5–0.75% (animation + header/sidebar), phone 0.07%.
  60/60 tests. The User Guide (Word) = the legacy generator's output stored statically as `public/docs/BUKU_PANDUAN_WFM_MEDIKA.doc`; outdated sentences were fixed
  (Firebase/Google Sheet/"Refresh Data Cloud" → PostgreSQL server; the scanner password `medika123` removed,
  replaced by the 1-click Scanner button). Other content as-is — the owner should review this guide again.
- **6b-1 Reports: skeleton + Record Absen tab ✅** (`ReportsView.jsx`, `components/reports/RecordsTab.jsx`,
  `src/lib/attendanceInfo.js`; API `GET /api/reports/attendance`, `POST /api/attendance/manual`, `PUT /api/attendance/:id`,
  `POST /api/attendance/delete`). 61/61 tests. Manual/correction modal 0.01%, table 0.5%; the header difference is the "Backup ke
  Google Sheet" (Backup to Google Sheet) button that was removed. Tightened: manual/correction attendance only for Admin/Manager (`perm_att_edit` of legacy was never
  defined), single delete now also requires `perm_rep_reset_att` (legacy had no check), 1 row per employee per day
  (manual attendance / correction onto an already-filled day is rejected with 409), check-out time must be after check-in.
- **6b-2 tabs Matriks, Jam Kerja, Rekap Pengajuan, Rekap Lembur ✅** (Matrix, Work Hours, Request Recap, Overtime Recap) (`MatrixTab.jsx` + `src/lib/matrix.js`,
  `WorkHoursTab.jsx`, `RequestReportTabs.jsx`; API `GET /api/reports/{matrix|workhours|leaves|overtime}`,
  `POST /api/reports/{leaves|overtime}/delete`). Matrix Copy (TSV + HTML to clipboard), Excel export of all tabs (file names &
  columns same as legacy, matrix with merged cells per month). 62/62 tests. Table content identical to legacy (matrix cells
  1/S, total overtime cost, work-hours KPIs); the pixel difference is only the "Backup ke Google Sheet" button that was removed.
- Per-tab permissions on the server: Record `perm_rep_records`, Matrix `perm_rep_matrix`, Work Hours `perm_rep_workhours`, Request
  Recap `perm_rep_leaves`, Overtime Recap `perm_rep_ot`; delete `perm_rep_reset_att`, and only the permitted warehouse may be accessed.
- Delete/save confirmation and success texts no longer mention "Cloud / Firebase / Google Spreadsheet" (no longer exist).
  Legacy logic: 24920-27460, 25735-26880 (records), 26881-27460 (matrix), 10302-10330 (matrix helper).
- Test tools: scripts `compare6..9.mjs` / `features7.mjs` in the session scratchpad; test server `PG_DATABASE=wfm_test PORT=3009 node --watch-path=src src/index.js`.

## Stage 7 results (15 Nov 2026)

- **Account Settings & Profile** (`SettingsView.jsx`): change name/phone/email (the name is also updated in attendance,
  leave and overtime history), change password, system colour theme (Admin/Manager, applies on all devices), font (per device).
- **Notification Sound Settings** (`AudioSettingsModal.jsx`): test playback, replace with a custom file (max. 2 MB, audio only),
  reset to default, AI voice that says the name (per device). Custom files are now stored on the server and automatically used by all scanner
  phones — the "Send/Fetch Sound to Cloud" panel was removed because it is no longer needed.
- **Account Access Rights** (`PermissionsView.jsx`, `backend/src/accounts.js`): select/search account, allow/deny 31 permissions, multi-warehouse
  access, presets (Allow/Deny All, Supervisor, Manager, Reset Role Default), save.
- All legacy screens have been moved; `PendingView` was removed. `legacy/` was moved to `..\WFM Medika - arsip legacy\`.
- The `package_app.py` deploy gate **passes** (required files, `/health`, security scan, SQL-compat) → `..\WFM Medika.zip`
  (100 files, 1.37 MB). Not yet uploaded to the Tech form (waiting for the owner).
- 64/64 tests. Side-by-side comparison: Settings 2.4%, Sound modal 0.9%, Access Rights 2.9%, phone 0.8% (the remainder is test data,
  preset emoji that used to be broken by encoding and are now correct, the "Realtime Firebase Sync 24/7" badge removed).
- **Tightened:** changing the password in Settings requires the current password (legacy did not) & minimum 8 characters; the access
  rights editor prevents escalation (non-Admins cannot grant permissions they do not hold / modify Admin-Manager), only the permitted warehouses
  may be accessed, scanner accounts cannot be configured; new accounts from the editor use `EMPLOYEE_INITIAL_PASSWORD` + must change it.
- Intentional difference: when access is limited to 1 warehouse, the account is not automatically switched to that warehouse (legacy switches if only
  "Akses Gudang MAI" (MAI Warehouse Access) is allowed) — switch warehouse via the employee data edit.

## Remaining for owner / Tech

1. Upload `..\WFM Medika.zip` to the Tech form (see `DEPLOY.en.md`) and run the cutover checklist in DEPLOY.md.
2. Test the real phone camera over HTTPS (stage 3).
3. Old decisions still open: the 4 leave + 15 overtime requests that exist only in Firestore; MAI GPS radius 100 vs 30 m.
4. Review the content of the User Guide (Word) — outdated sentences have been fixed where necessary.
5. Optional: a command to reset the Admin password from the server (not yet built).

## Important notes

- **Opening `legacy/index.html` in a browser still writes to production Firestore** (the old application's automatic sync).
  Use a separate browser profile; do not log in with a real account / press save buttons there.
- Employee passwords in the old application are stored as plain text (Supabase, Firestore, localStorage). In PostgreSQL
  there is only a bcrypt hash. The export files in `..\WFM Medika - arsip data\` still contain plain text — keep them safe / delete them
  after cutover.
- Refill the dev database from the export: `cd backend && node scripts/import-legacy.js "<export folder>" --replace`.
  New export (read-only): see the comments in `backend/scripts/export-legacy.js`.

## How to run on a laptop

```bash
npm run dev:db        # PostgreSQL 127.0.0.1:5435 + Adminer http://127.0.0.1:8084 (docker/.env)
npm run dev           # Vite http://localhost:5175 + Node API :3005 (backend/.env)
# or the full production form:
docker compose up -d --build   # http://localhost:3030
```

## Where important things are

| What | Where |
|---|---|
| Old application (reference, outside the project) | `..\WFM Medika - arsip legacy\index.html` |
| React frontend | `src/` |
| Node.js backend | `backend/src/` |
| PostgreSQL schema | `database/postgres/001_schema.sql` |
| Login, session, access rights | `backend/src/auth.js`, `backend/src/permissions.js` |
| Export / import of old data | `backend/scripts/export-legacy.js`, `import-legacy.js`, `legacy/normalize.js` |
| Deploy for Tech | `DEPLOY.en.md`, `app.manifest.yaml`, `.env.default` |
| Gemini / data archives | `..\WFM Medika - arsip gemini\`, `..\WFM Medika - arsip data\` |
