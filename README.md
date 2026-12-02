# WFM Medika

> English version: README.en.md

Workforce Management & presensi barcode Gudang MBI dan MAI — sedang dimigrasi dari satu file HTML
(`legacy/index.html`) ke React + Node.js + PostgreSQL + Docker.

- Status migrasi: [STATUS_MIGRASI_DAN_GO_LIVE.md](STATUS_MIGRASI_DAN_GO_LIVE.md)
- Deploy: [DEPLOY.md](DEPLOY.md)
- Aturan pengembangan & keamanan: [CLAUDE.md](CLAUDE.md)

```bash
npm install && npm --prefix backend install
cp docker/.env.example docker/.env && cp backend/.env.example backend/.env   # lalu isi password yang sama
npm run dev:db     # PostgreSQL + Adminer (Docker)
npm run dev        # https://localhost:5175 (sertifikat self-signed; DEV_HTTP=1 untuk http)
```

## Dokumen

| File (Indonesia) | English version | Isi |
|---|---|---|
| `DEPLOY.md` | `DEPLOY.en.md` | Panduan deploy Docker untuk tim Tech |
| `STATUS_MIGRASI_DAN_GO_LIVE.md` | `MIGRATION_STATUS_AND_GO_LIVE.md` | Status migrasi & checklist go-live |
| `SECURITY_CHECKLIST.md` | `SECURITY_CHECKLIST.en.md` | Kontrol keamanan |
| `database/README.md` | `database/README.en.md` | Skema database PostgreSQL |
| `public/docs/BUKU_PANDUAN_WFM_MEDIKA.doc` | – | Buku panduan pengguna (diunduh dari dashboard) |
| – | `CLAUDE.md` | Aturan proyek untuk Claude |
