# WFM Medika

> Indonesian version: README.md

Workforce Management & barcode attendance (absensi) for the MBI and MAI Warehouses — being migrated from a single HTML file
(`legacy/index.html`) to React + Node.js + PostgreSQL + Docker.

- Migration status: [MIGRATION_STATUS_AND_GO_LIVE.md](MIGRATION_STATUS_AND_GO_LIVE.md)
- Deploy: [DEPLOY.en.md](DEPLOY.en.md)
- Development & security rules: [CLAUDE.md](CLAUDE.md)

```bash
npm install && npm --prefix backend install
cp docker/.env.example docker/.env && cp backend/.env.example backend/.env   # then fill in the same password
npm run dev:db     # PostgreSQL + Adminer (Docker)
npm run dev        # http://localhost:5175
```

## Documents

| English | Indonesian version | Contents |
|---|---|---|
| `DEPLOY.en.md` | `DEPLOY.md` | Docker deployment guide for the Tech team |
| `MIGRATION_STATUS_AND_GO_LIVE.md` | `STATUS_MIGRASI_DAN_GO_LIVE.md` | Migration status & go-live checklist |
| `SECURITY_CHECKLIST.en.md` | `SECURITY_CHECKLIST.md` | Security controls |
| `database/README.en.md` | `database/README.md` | PostgreSQL database schema |
| – | `public/docs/BUKU_PANDUAN_WFM_MEDIKA.doc` | User handbook (Indonesian, downloadable from the dashboard) |
| `CLAUDE.md` | – | Project rules for Claude |
