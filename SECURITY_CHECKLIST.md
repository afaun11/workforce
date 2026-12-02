# Security Checklist — WFM Medika

> English version: SECURITY_CHECKLIST.en.md

**Diperbarui:** 15 November 2026 (tahap 1 — database + login API)
**ASVS Target Level:** L1 (+ kontrol L2 untuk data karyawan & lokasi)
**Risk Tier:** Elevated (data karyawan, presensi + GPS)

Legenda: [x] sudah ada · [ ] belum (tahap yang mengerjakan di kurung)

## Input Handling
- [x] Query database lewat Knex berparameter / builder (SQL-compat check bersih)
- [x] Validasi input endpoint login (gudang allowlist, panjang, tipe); endpoint data menyusul per tahap
- [x] Output React lewat JSX (tanpa `dangerouslySetInnerHTML`)
- [x] Tidak ada eval / kode dinamis

## Authentication
- [x] Password bcrypt; password teks-biasa aplikasi lama di-hash saat impor
- [x] Password universal admin & login kata kunci tanpa password dari aplikasi lama dihapus
- [x] 18 akun dengan password bawaan wajib ganti password saat login pertama; password baru min 8, bukan bawaan
- [x] Rate limit login (8 gagal/NIK, 30/IP per 15 menit) + scanner-login (60/IP)
- [x] Pesan gagal login generik + log keamanan (login_failed / login_success / password_changed)
- [x] Sesi: token 256-bit, DB simpan SHA-256, 45 menit idle / 12 jam absolut, logout menghapus sesi
- [x] Sesi scanner tanpa izin apa pun; `blockScanner` tersedia — wajib dipasang di router data (tahap 3+)
- [ ] `requirePasswordChanged` dipasang di semua router data (tahap 3+)

## Secret Management
- [x] Tidak ada rahasia di kode baru (kunci Supabase/Firebase/Apps Script hanya di `legacy/`, tidak dipakai)
- [x] Rahasia dari environment; `.env` di `.gitignore` dan `.dockerignore`
- [x] Template: `.env.default`, `backend/.env.example`, `docker/.env.example`

## Data Protection
- [x] `Cache-Control: no-store` default untuk API
- [x] Log keamanan tanpa password/token/NIK mentah (`idFingerprint`)
- [x] Data karyawan lama disimpan di luar proyek (`..\WFM Medika - arsip data\`)

## Communication & Headers
- [x] HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, Referrer-Policy
- [x] CSP: API `default-src 'none'`; halaman `script-src 'self'` (tanpa CDN)
- [x] Permissions-Policy: kamera & lokasi hanya origin sendiri
- [x] CORS hanya same-host (tidak pernah `*`)
- [ ] HTTPS di reverse proxy produksi (Tech, saat deploy)

## Error Handling
- [x] Error handler global tanpa stack trace / SQL ke klien (diuji)
- [x] Log event keamanan 401/403/429 terpusat

## Scanner (security_scan.py)
- [x] Kode baru: 0 temuan (selain file `.env` lokal yang memang tidak ikut paket)
- [ ] `legacy/index.html`: 178 temuan (aplikasi lama) — folder dikeluarkan dari proyek di tahap 7
