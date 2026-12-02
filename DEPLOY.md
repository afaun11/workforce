# Deploy — WFM Medika

> English version: DEPLOY.en.md

> **Status: tahap 0 (kerangka). Belum siap produksi** — lihat `STATUS_MIGRASI_DAN_GO_LIVE.md`. Dokumen ini dilengkapi di tahap 7.

Sistem Workforce Management & presensi barcode Gudang PT Medika Bina Investama (MBI) dan PT Medika Akses
Investama (MAI): presensi scan ID card (kamera HP / PDA) dengan radius GPS, data karyawan & ID card, cuti, lembur,
laporan.

| Bagian | Teknologi |
|---|---|
| Frontend | React 19 + Vite + Tailwind CSS 3.4 |
| Backend | Node.js 24 + Express 5 + Knex (`backend/`) |
| Database | PostgreSQL 16, satu database `wfm_db` |
| Jalan | Docker: image `app` (frontend + API, port 3000) + `db` (PostgreSQL) |

## Bentuk runtime

```
Internet ── HTTPS ──► reverse proxy / load balancer (TLS di sini — wajib, kamera & GPS butuh HTTPS)
                          │  http
                          ▼
                 app :3000 (Express, user non-root "node")
                   ├─ /         -> React (dist/, dibuild di dalam image)
                   ├─ /api/*    -> API JSON
                   └─ /health   -> {"status":"ok","db":true}
                          │
                          ▼
                 db :5432 (hanya jaringan internal compose, TIDAK dibuka ke host)
```

## Persistensi (WAJIB di-backup)

| Volume | Isi |
|---|---|
| `pgdata` | database PostgreSQL |

## Langkah deploy

1. `cp .env.default .env` → isi `PG_PASSWORD` (acak panjang), `EMPLOYEE_INITIAL_PASSWORD`, `TRUST_PROXY` (jumlah proxy di depan app, biasanya `1`), `APP_PORT`.
2. `docker compose up -d --build` — skema dibuat otomatis dari `database/postgres/*.sql` saat volume DB masih kosong.
3. Cek: `curl http://<host>:<APP_PORT>/health` → `{"status":"ok","db":true}`.

## Data awal (sekali, saat pindah dari aplikasi lama)

Data aplikasi lama ada di Supabase + Firestore + Firebase Realtime DB. Dua langkah — keduanya bisa dijalankan dari
laptop admin atau dari container `app`:

1. **Ekspor (hanya membaca)** — alamat & kunci diambil dari aplikasi lama (arsip `..\WFM Medika - arsip legacy\index.html`, tidak disimpan di kode):
   ```bash
   cd backend
   LEGACY_SUPABASE_URL=https://<proyek>.supabase.co LEGACY_SUPABASE_KEY=<publishable key> \
   LEGACY_FIREBASE_MBI=<project id MBI> LEGACY_FIREBASE_MAI=<project id MAI> \
   node scripts/export-legacy.js "<folder DI LUAR proyek>"
   ```
2. **Impor** ke PostgreSQL (satu transaksi; gagal = tidak ada yang berubah; jumlah baris dicek):
   ```bash
   docker compose run --rm -v "<folder legacy-export-...>:/import" app \
     node scripts/import-legacy.js /import            # --dry-run untuk uji, --replace untuk menimpa
   ```
   Laporan `import-report.json` (tanpa password) ditulis di folder export.

Setelah impor: semua user login ulang; akun yang masih memakai password bawaan wajib membuat password baru.
File export berisi password lama dalam teks biasa — simpan aman, hapus setelah cutover selesai.

## Checklist hari pindah (cutover)

1. Umumkan jam pindah; minta semua pos berhenti scan di aplikasi lama ±10 menit (aplikasi baru wajib online saat scan).
2. Jalankan **Ekspor** lalu **Impor** di atas (`--dry-run` dulu, lalu impor sungguhan). Cek angka di `import-report.json`.
3. Isi `.env`: `PG_PASSWORD`, `EMPLOYEE_INITIAL_PASSWORD`, `TRUST_PROXY`; `docker compose up -d --build`; cek `/health`.
4. Pasang HTTPS (wajib untuk kamera HP & GPS di pos scanner). Uji 1 scan masuk + 1 scan pulang dari HP asli.
5. Login Admin MBI & MAI → Pengaturan: pilih tema; Suara Notifikasi bila memakai suara kustom (dulu tersimpan per HP).
6. Beri tahu akun dengan password bawaan (daftar di STATUS_MIGRASI_DAN_GO_LIVE.md) bahwa mereka wajib membuat password baru saat login.
7. Setelah stabil: hapus folder export (berisi password lama teks biasa), cabut/rotasi kunci Supabase & Firebase lama,
   matikan aplikasi lama.

## Variabel environment

| Nama | Wajib | Keterangan |
|---|---|---|
| `PG_USER` | ya | user PostgreSQL (dipakai container `db` dan `app`) |
| `PG_PASSWORD` | ya | password PostgreSQL, acak panjang |
| `EMPLOYEE_INITIAL_PASSWORD` | ya | password awal akun manajemen baru (min 8 karakter); pemilik akun wajib menggantinya saat login pertama |
| `PG_DATABASE` | tidak | default `wfm_db` |
| `PG_SSL` | tidak | `true` = koneksi TLS terverifikasi ke PostgreSQL (database cloud, mis. Supabase); kosong untuk container `db` |
| `PG_SSL_CA` | tidak | path file CA bila sertifikat server PostgreSQL tidak dipercaya Node bawaan |
| `APP_PORT` | tidak | port host untuk app, default `3030` |
| `TRUST_PROXY` | ya di produksi | jumlah reverse proxy di depan app (biasanya `1`) |

## Alternatif: Vercel (dipakai sejak 2 Des 2026, menggantikan workforce-neon versi lama)

- `vercel.json`: Vite build -> `dist/` disajikan statis; `/api/*` dan `/health` -> satu function `api/index.js`
  (Express yang sama dengan Docker), region `sin1` (dekat Supabase ap-southeast-1).
- Environment Variables (Vercel > Project > Settings > Environment Variables, scope Production):
  `PG_HOST`, `PG_PORT=5432` (Session pooler, BUKAN 6543), `PG_USER`, `PG_PASSWORD`, `PG_DATABASE=postgres`,
  `PG_SSL=true`, `PG_SSL_CA` = **isi** sertifikat `prod-ca-2021.crt` (tempel teksnya, mulai `-----BEGIN CERTIFICATE-----`),
  `PG_POOL_MAX=3`, `TRUST_PROXY=1`, `EMPLOYEE_INITIAL_PASSWORD`, `NODE_ENV=production`.
- Batas Vercel: body request maks. 4,5 MB; pembatas percobaan login disimpan per instance function.
