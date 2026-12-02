<div align="center">

<img src="public/images/logo-web.png" alt="WFM Medika" width="88" />

# WFM Medika

**Workforce Management & Presensi Barcode untuk Gudang MBI dan MAI**

Absensi berbasis kartu ID + GPS, pengajuan cuti & lembur dua tingkat, dan laporan rekap — dalam satu aplikasi web.

[![Live](https://img.shields.io/badge/Live-workforce--neon.vercel.app-0f172a?style=for-the-badge&logo=vercel&logoColor=white)](https://workforce-neon.vercel.app)

![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![Vite](https://img.shields.io/badge/Vite-646cff?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_3-0f172a?style=flat-square&logo=tailwindcss&logoColor=38bdf8)
![Express](https://img.shields.io/badge/Express_5-000000?style=flat-square&logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-336791?style=flat-square&logo=postgresql&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js_≥20-339933?style=flat-square&logo=nodedotjs&logoColor=white)

</div>

<br />

<p align="center">
  <img src=".github/assets/dashboard.png" alt="Dashboard WFM Medika" width="100%" />
</p>

## Fitur Utama

| | Fitur | Keterangan |
|---|---|---|
| 📷 | **Scan Absensi** | Kamera HP, PDA handheld, atau barcode gun. Input hanya dari alat scanner — ketik manual & tempel diblokir. |
| 📍 | **Validasi Radius GPS** | Setiap scan wajib berada dalam radius gudang. Titik & radius diatur lewat peta interaktif (OpenStreetMap). |
| 🪪 | **Kartu ID Karyawan** | Cetak kartu ID dengan barcode/QR, unggah data karyawan massal dari Excel. |
| 📝 | **Cuti, Sakit & Lembur** | Pengajuan dengan persetujuan dua tingkat (Supervisor → Manager) dan perhitungan upah lembur otomatis. |
| 📊 | **Laporan & Rekap** | Record absen harian, matriks hari kerja, jam kerja, ekspor Excel 3-sheet & cadangan JSON. |
| 🔐 | **Hak Akses Berbasis Peran** | 7 peran & 31 izin granular, dicek di server; data dibatasi per gudang. |

## Tampilan

<table>
  <tr>
    <td width="62%"><img src=".github/assets/login.png" alt="Halaman login" /></td>
    <td width="38%"><img src=".github/assets/scanner.png" alt="Pos scanner absensi (mobile)" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Login NIK + akses cepat pos scanner</sub></td>
    <td align="center"><sub>Pos scanner PDA / barcode gun</sub></td>
  </tr>
</table>

## Arsitektur

```mermaid
flowchart LR
  A["Browser / PDA<br/>React 19 SPA"] -- "HTTPS /api/*" --> B["Express 5 API<br/>(Vercel Function)"]
  B -- "Knex + TLS" --> C[("PostgreSQL 16")]
  A -. "tile peta" .-> D["OpenStreetMap"]
```

- **Satu sumber data:** PostgreSQL. Waktu disimpan `timestamptz`, tanggal mengikuti kalender **WIB**.
- **Aturan bisnis di server:** status telat, sesi absen, radius GPS, dan approval berjalan di API — klien hanya menampilkan.
- **Satu baris absensi** per (gudang, NIK, tanggal), dikunci dengan advisory lock agar scan ganda tidak bentrok.

## Struktur Proyek

```
├── api/                 # Entry Vercel Function → backend Express
├── backend/src/         # API: auth, absensi, karyawan, pengajuan, laporan, izin
├── database/postgres/   # Skema SQL (dijalankan berurutan)
├── public/              # Logo, suara notifikasi, buku panduan, version.json
├── src/                 # Frontend React (views, components, lib)
└── vercel.json          # Build, rewrite /api, security headers
```

## Menjalankan Secara Lokal

**Prasyarat:** Node.js ≥ 20.12 dan PostgreSQL 16.

```bash
# 1. Install dependensi
npm install && npm --prefix backend install

# 2. Siapkan database
createdb wfm_db
for f in database/postgres/*.sql; do psql -d wfm_db -f "$f"; done

# 3. Konfigurasi (isi koneksi database & password awal)
cp backend/.env.example backend/.env

# 4. Jalankan web + API
npm run dev              # https://localhost:5175  (DEV_HTTP=1 untuk http)
```

<details>
<summary><b>Variabel lingkungan</b></summary>

| Variabel | Keterangan |
|---|---|
| `PG_HOST`, `PG_PORT`, `PG_USER`, `PG_PASSWORD`, `PG_DATABASE` | Koneksi PostgreSQL |
| `PG_SSL`, `PG_SSL_CA` | TLS ke database cloud (`PG_SSL_CA` boleh path file atau isi PEM) |
| `PG_POOL_MAX` | Ukuran pool koneksi (serverless: kecil, mis. `3`) |
| `EMPLOYEE_INITIAL_PASSWORD` | Password awal akun baru (wajib diganti saat login pertama) |
| `TRUST_PROXY` | Jumlah reverse proxy di depan aplikasi |
| `HOST`, `PORT` | Alamat server API lokal |

</details>

## Deploy

Setiap push ke `main` otomatis di-deploy oleh **Vercel**: frontend dibangun ke `dist/`, sedangkan `/api/*` dan `/health` diarahkan ke satu Vercel Function (`api/index.js`). Variabel lingkungan diatur di dashboard Vercel.

## Keamanan

- Password **bcrypt**, token sesi acak disimpan sebagai hash SHA-256, logout otomatis 45 menit tidak aktif.
- Login dibatasi laju (rate limit) dan setiap kegagalan dicatat.
- Semua query terparameterisasi; otorisasi peran, izin, dan gudang dicek di setiap endpoint.
- Security headers ketat: CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`.

---

<div align="center">
<sub>Dibangun untuk operasional Gudang <b>Medika Bina Investama</b> · Penggunaan internal</sub>
</div>
