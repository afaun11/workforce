# Security Checklist — WFM Medika

> Indonesian version: SECURITY_CHECKLIST.md

**Updated:** 15 November 2026 (stage 1 — database + login API)
**ASVS Target Level:** L1 (+ L2 controls for employee and location data)
**Risk Tier:** Elevated (employee data, attendance + GPS)

Legend: [x] already in place · [ ] not yet (the stage that will address it is in parentheses)

## Input Handling
- [x] Database queries go through parameterized Knex / the builder (SQL-compat check clean)
- [x] Login endpoint input validation (warehouse allowlist, length, type); data endpoints to follow per stage
- [x] React output goes through JSX (no `dangerouslySetInnerHTML`)
- [x] No eval / dynamic code

## Authentication
- [x] bcrypt passwords; plain-text passwords from the old application are hashed on import
- [x] Universal admin password and passwordless keyword login from the old application removed
- [x] 18 accounts with a default password must change their password at first login; new password min 8, not the default
- [x] Login rate limit (8 failures/NIK, 30/IP per 15 minutes) + scanner-login (60/IP)
- [x] Generic login failure message + security log (login_failed / login_success / password_changed)
- [x] Sessions: 256-bit token, DB stores SHA-256, 45 minutes idle / 12 hours absolute, logout deletes the session
- [x] Scanner session has no permissions at all; `blockScanner` is available — must be mounted on the data routers (stage 3+)
- [ ] `requirePasswordChanged` mounted on all data routers (stage 3+)

## Secret Management
- [x] No secrets in the new code (Supabase/Firebase/Apps Script keys only in `legacy/`, not used)
- [x] Secrets come from the environment; `.env` is in `.gitignore` and `.dockerignore`
- [x] Templates: `.env.default`, `backend/.env.example`, `docker/.env.example`

## Data Protection
- [x] `Cache-Control: no-store` by default for the API
- [x] Security logs without raw passwords/tokens/NIK (`idFingerprint`)
- [x] Old employee data is stored outside the project (`..\WFM Medika - arsip data\`)

## Communication & Headers
- [x] HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, Referrer-Policy
- [x] CSP: API `default-src 'none'`; pages `script-src 'self'` (no CDN)
- [x] Permissions-Policy: camera & location only for its own origin
- [x] CORS same-host only (never `*`)
- [ ] HTTPS on the production reverse proxy (Tech, at deploy time)

## Error Handling
- [x] Global error handler without stack trace / SQL to the client (tested)
- [x] Centralized security event log for 401/403/429

## Scanner (security_scan.py)
- [x] New code: 0 findings (apart from the local `.env` file, which is not part of the package)
- [ ] `legacy/index.html`: 178 findings (old application) — folder removed from the project in stage 7
