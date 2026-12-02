# Catatan Status — WFM Medika (migrasi `legacy/index.html` → React + Node.js + PostgreSQL + Docker)

> English version: MIGRATION_STATUS_AND_GO_LIVE.md

Terakhir diperbarui: 15 November 2026

## Latar belakang

- Aplikasi lama = satu file `legacy/index.html` (± 30.000 baris: HTML + Tailwind CDN + ± 25.800 baris JavaScript).
  Data tersebar di Supabase, Firestore (2 proyek), Google Sheets, GitHub, dan localStorage browser.
- Percobaan migrasi sebelumnya (Gemini) hanya membungkus HTML lama di dalam React; backend & PostgreSQL-nya
  tidak pernah dipakai aplikasi. Diarsipkan ke `..\WFM Medika - arsip gemini\`.

## Keputusan owner (15 Nov 2026)

| Hal | Keputusan |
|---|---|
| Penyimpanan data | Hanya PostgreSQL. Supabase, Firestore, localStorage (sebagai data) ditinggalkan |
| Google Sheets (baca "RECORD ABSEN" + webhook Apps Script) | Dihapus |
| Halaman GitHub/Cloud (backup ke repo) | Dihapus, diganti backup database PostgreSQL |
| Login | Sama seperti aplikasi lama: NIK + password; tombol Scanner MBI/MAI 1-klik tanpa password |
| Frontend | React 19 + Vite + Tailwind v3.4 (sama dengan CDN lama, supaya tampilan identik) |

## Tahapan

| Tahap | Isi | Status |
|---|---|---|
| 0 | Arsip hasil Gemini, kerangka proyek (backend/, database/, docker/, Docker, dokumen) | ✅ Selesai 15 Nov 2026 |
| 1 | Skema PostgreSQL, impor data dari Supabase/Firestore (baca saja), API login & hak akses | ✅ Selesai 15 Nov 2026 |
| 2 | React: layout, tema, login, navigasi per peran | ✅ Selesai 15 Nov 2026 |
| 3 | Presensi scanner (kamera HP, PDA/barcode gun, radius GPS, suara) | ✅ Selesai 15 Nov 2026 (kamera perlu uji di HP asli) |
| 4 | Karyawan, impor Excel, ID Card (unduh satuan & ZIP) | ✅ Selesai 15 Nov 2026 |
| 5 | Cuti, Lembur, alur persetujuan | ✅ Selesai 15 Nov 2026 |
| 6 | Dashboard, Laporan/Matriks, ekspor Excel/Word | ✅ Selesai 15 Nov 2026 |
| 7 | Pengaturan, `legacy/` keluar dari proyek, deploy gate `package_app.py`, dokumen cutover | ✅ Selesai 15 Nov 2026 |

Aturan kerja: satu tahap per sesi; setiap layar dibandingkan berdampingan dengan `legacy/index.html` di browser.

## Hasil tahap 0 (15 Nov 2026)

- Container Docker Gemini (`wfm_medika_app`, `wfm_postgres_db`) dihentikan; volume `wfmmedika_pgdata` dibiarkan
  (boleh dihapus nanti: `docker volume rm wfmmedika_pgdata`).
- Dipindah ke `..\WFM Medika - arsip gemini\`: src/, server.cjs, db.cjs, schema.sql, Dockerfile, docker-compose.yml,
  *.bat, README.md, dist/, scripts/, tsconfig*, vite.config.ts, public/js/, public/data/seedData.js, dll.
- `data/all_employees.json` (183 karyawan + password) → `..\WFM Medika - arsip data\`.
- `public/index.html` (aplikasi asli) → `legacy/index.html` (+ salinan logo & suara agar tampil sama saat dibuka).
- Kerangka baru: React (Vite, Tailwind 3.4, font lokal), backend Express 5 + Knex/pg (header keamanan, CORS
  same-host, `/health`, error handler, log keamanan, rate limiter), PostgreSQL dev, Docker produksi.
- Verifikasi: 5/5 tes backend, lint bersih, build Vite OK, `npm run dev` + `/health` OK, image Docker sehat.

## Hasil tahap 1 (15 Nov 2026)

### Sumber data aplikasi lama (ternyata 5 tempat)
| Sumber | Isi | Terbaca |
|---|---|---|
| Supabase | wfm_users 185, wfm_attendance 9.051, wfm_leaves 17, wfm_overtime 20 | ✅ (sumber resmi aplikasi lama) |
| Firestore MBI / MAI | users, presensi (1.245 / 850), cuti, lembur, `_metadata` (GPS, NIK nonaktif, tombstone) | ✅ |
| Realtime DB MAI | salinan lama MAI + 363 presensi impor Google Sheet + tombstone | ✅ |
| Realtime DB MBI | `wfm_database` | ❌ dikunci (401) — `wfm_audio` terbaca |
| Audio (Realtime DB) | suara berhasil/gagal = file yang sama dengan `public/audio/suara absen-*.mpeg` | ✅ (tidak perlu diimpor) |

Salinan mentah: `..\WFM Medika - arsip data\legacy-export-20261115-1507\` (+ `import-report.json`).

### Hasil impor ke PostgreSQL (dev)
| Data | Jumlah | Catatan |
|---|---|---|
| Karyawan | 183 | 185 baris − 2 duplikat NIK `MBI26-127`; 8 nonaktif |
| Presensi | 3.954 hari (MBI 3.101, MAI 853) | 10.500+ baris mentah → 1 baris per karyawan per hari, logika = `sanitizeAttendanceDatabase` lama |
| Cuti / Lembur | 17 / 20 | dari Supabase |
| Titik GPS | MBI −6.263295, 106.877066 r 30 m · MAI −6.217808, 106.889398 r 100 m | |

Kenapa presensi menyusut: 2.947 dari 3.944 kombinasi (karyawan, tanggal) di Supabase punya baris ganda — pasangan
"scan asli" + "impor Google Sheet" (`-gs-`) dengan jam masuk sama. Aplikasi lama menyatukannya saat ditampilkan;
sekarang disatukan sekali saat impor. 185 sesi bercatatan "Selesai Otomatis" menjadi Miss Scan (aturan lama).

### Login & hak akses (API)
- `POST /api/auth/login`, `/api/auth/scanner-login`, `GET /api/auth/me`, `/logout`, `/change-password`,
  `/switch-warehouse`. 31 izin `perm_*` + bawaan peran = port `getDefaultPermissions`/`hasPermission`.
- Sama dengan aplikasi lama: NIK/nama/barcode/email/HP, kata kunci `admin`/`manager`/`absen`, scanner tanpa password,
  staff murni tidak bisa login, admin terkunci ke gudangnya, manager/akun multi-gudang bisa pindah gudang, sesi 45 menit.
- **Diperketat (keamanan):** tidak ada lagi password universal admin (`password123`, `admin123`, `adminmbi123`);
  pencarian akun sebagian nama dihapus (dulu bisa memilih orang yang salah); pesan gagal generik; batas percobaan
  login; password baru minimal 8 karakter (dulu 6) dan tidak boleh password bawaan.
- **18 akun masih memakai password bawaan** (`medika123` / `adminmai123`) → tetap bisa login dengan itu, lalu
  WAJIB ganti saat login pertama: MAI26-046..051, ADM-MAI, MBI26-006, -008, -009, -010, -011, -121..125, MGR001.

### ⚠️ Perlu keputusan owner
1. **4 cuti + 15 lembur hanya ada di Firestore** (status pending, dibuat 9–12 Nov, tidak pernah masuk Supabase;
   termasuk 8 lembur MBI26-030 tgl 1 Nov yang dibuat beruntun dalam 30 detik). Saat ini TIDAK diimpor. Daftar lengkap
   di `import-report.json`. Bila perlu: `node scripts/import-legacy.js <folder> --replace --include-firestore-only-requests`.
2. **Radius GPS MAI**: Realtime DB 14 Nov = 100 m, Firestore 13 Nov = 30 m. Dipakai 100 m (terbaru). Pastikan yang benar.

## Hasil tahap 2 (15 Nov 2026)

- Layar login, modal wajib ganti password, header, sidebar (bisa diciutkan), menu geser HP, navigasi bawah HP,
  pengalih gudang, tema warna (navy/emerald/indigo) & font — markup + kelas disalin dari `legacy/index.html`;
  CSS lama disalin UTUH ke `src/index.css` (ID/class sama: `#app-sidebar`, `.sidebar-link`, `.is-scanner-mode`, ...).
- Aturan menu per peran = port `applyRolePermissions()` + `switchView()` (`src/lib/navigation.js`).
- Isi tiap menu masih layar sementara (judul asli + "dipindahkan pada tahap N").

### Cara verifikasi (berdampingan di browser, 1400×800 dan HP 390 px)
`legacy/index.html` dibuka OFFLINE (semua fetch/XHR ke luar diblokir lewat skrip awal → tidak menyentuh
Supabase/Firestore produksi; jalan dengan data seed bawaan). Versi baru = build produksi dengan database uji `wfm_test`.
| Cek | Hasil |
|---|---|
| Login (desktop) | identik |
| Kerangka admin: header, badge, sidebar, warna tema | identik — style terhitung (font, ukuran, warna, padding, radius, bayangan) 17 elemen sama |
| Mode scanner MAI | identik (logo MAI, tanpa sidebar / Profil / navigasi bawah) |
| HP: navigasi bawah & menu geser | identik |
| Menu per peran (supervisor, coordinator, manager) | daftar menu, teks navbar, layar pertama SAMA PERSIS |
| Konsol browser | tanpa error / pelanggaran CSP |

Perbedaan yang DISENGAJA:
- Tombol "Supabase: 24/7 Online" / Cloud Sync & menu "Database Cloud 24/7" dihapus (keputusan owner).
- Aplikasi lama punya pita putih 24 px di atas halaman — penyebabnya karakter BOM (U+FEFF) nyasar di awal `<body>`
  (artefak encoding file), tidak ditiru.
- Header HP aplikasi lama terpotong (tombol Logout tinggal "L") karena tombol Supabase; versi baru muat.
- Modal ganti password: minimal 8 karakter (dulu 6) + tombol "Batal & Logout"; kolom "Password Saat Ini" hanya
  muncul bila halaman dimuat ulang sebelum password diganti.
- Tombol "Suara Notif" masih menampilkan pemberitahuan (pengaturan suara dipindah di tahap 7).

## Hasil tahap 3 (15 Nov 2026)

- Layar Absensi Barcode: kamera HP (html5-qrcode 2.3.8, QR), Scanner External PDA/Barcode Gun (auto-submit,
  deteksi alat fisik vs ketik manual), Absen Masuk/Keluar, toast hasil scan, suara berhasil/gagal (+ TTS opsional),
  kartu "Absen Berhasil Tercatat", Riwayat Scan Hari Ini — markup dari `legacy/index.html`.
- Semua aturan presensi pindah ke SERVER (`backend/src/attendance.js`, port `processAttendanceScan`) dan memakai
  JAM SERVER (dulu jam HP). Satu karyawan dikunci per scan supaya dua pos tidak mencatat ganda.
- Aturan yang dipertahankan persis: pencocokan kartu (NIK, spasi/strip, `NIK|Nama`, JSON, URL `?nik=`, nama, akhiran
  unik), nonaktif ditolak, beda gudang ditolak, terlambat = menit 1–30 tiap jam, scan masuk ganda, "Shift Hari Ini
  Sudah Selesai", pulang < 1 menit ditolak, sesi > 18 jam = Miss Scan, shift malam lintas hari, radius GPS + 10 m;
  GPS tidak dicek untuk kamera akun Scanner/Admin, wajib untuk PDA (kecuali uji Admin); cache GPS 2 menit hanya
  untuk posisi dalam radius.
- Endpoint: `GET /api/attendance/scan-config`, `POST /api/attendance/scan`, `GET /api/attendance/today`.
- Uji: 11 tes otomatis presensi (total 46/46). Berdampingan di browser vs aplikasi lama (offline): tampilan layar
  (style terhitung sama), mode PDA, tabel riwayat, toast; skenario masuk / masuk ganda / pulang < 1 menit / kartu
  tidak terdaftar / ketik manual / di luar radius (jarak 813 m sama) → teks hasil IDENTIK.

Belum bisa diuji otomatis: **pemindaian kamera sungguhan** (butuh HP + izin kamera + HTTPS). Uji di HP setelah
ada alamat HTTPS (atau di laptop lewat http://localhost).

Perbedaan yang disengaja:
- Jam presensi = jam server (WIB), bukan jam HP.
- Kasus langka: masuk sebelum 06:00 tanpa pulang lalu masuk lagi > 18 jam kemudian di TANGGAL yang sama → aplikasi
  lama membuat baris kedua lalu menyatukannya (jam masuk kedua hilang); sekarang ditolak dengan pesan
  "Presensi Hari Ini Sudah Tercatat" (Miss Scan) agar Admin mengoreksi.
- Antrean offline (outbox) & sinkron Supabase/Firestore dihapus — HP wajib online saat scan.
- Suara kustom Admin (Pengaturan Suara) menyusul di tahap 7; sekarang memakai file resmi `suara absen-*.mpeg`.

## Hasil tahap 4 (15 Nov 2026)

- Layar **Data Karyawan** (tabel, cari, filter status, pilih massal, aktif/nonaktif, hapus, bersihkan ghost, reset),
  modal Tambah/Edit, **Upload/Download Excel + Template**, layar **Kartu ID** (pratinjau, PNG HD, cetak, ZIP semua,
  lembar A4), pengaturan GPS gudang (radius; titik resmi terkunci). Backend `backend/src/employees.js`, 55/55 tes.
- Verifikasi berdampingan (legacy offline vs build baru, 127 karyawan seed): 127 baris tabel identik (teks), PNG kartu
  HD 0 piksel beda, QR terbaca. Selisih piksel per layar: karyawan 0,5% · HP 0,02% · modal tambah/edit 0,01% ·
  modal GPS 0,4% · Absensi 0,5% — sisanya hanya bagian yang memang dihapus (tombol Supabase, menu Database Cloud) dan
  teks header dari data uji. Uji fungsi: ekspor 127 baris → impor ulang (127 diperbarui, 0 baru, 0 dihapus), template
  (kolom sama dengan legacy), PNG, ZIP 127 kartu, cetak satuan & A4 127 kartu, tanpa error konsol.
- **Quirks mode (keputusan 15 Nov):** `legacy/index.html` diawali dua BOM, karakter kedua jatuh sebelum `<!DOCTYPE>`
  sehingga browser memakai QUIRKS mode (juga asal pita 24px). Seluruh tampilan lama tersetel di mode itu, jadi
  `index.html` baru SENGAJA tanpa doctype (render identik; dengan doctype baris teks kecil ±1px lebih tinggi).
- Ditemukan & diperbaiki saat verifikasi:
  - Panel tersembunyi legacy (class `hidden`) tetap dihitung selektor `space-y-*` Tailwind → layar non-dashboard
    dapat margin atas 24px, judul kamera Absensi 16px. Ditiru dengan elemen saudara tersembunyi (`AppShell`,
    `AttendanceView`).
  - Modal & toast presensi kini dirender ke `<body>` lewat `src/components/BodyPortal.jsx` (seperti legacy).
  - Password awal akun manajemen baru tidak lagi di kode: env `EMPLOYEE_INITIAL_PASSWORD` (wajib ganti saat login).
- Perbedaan yang disengaja: teks rusak encoding legacy (`â€"`, `Å“â€œ`) ditulis benar (`×`, `✓`); QR dibuat lokal
  (legacy memanggil api.qrserver.com); koordinat GPS tampil read-only "titik resmi terkunci" (legacy: tampak bisa diedit
  tapi isian diabaikan — titik selalu dikunci ke titik resmi).

## Hasil tahap 5 (15 Nov 2026)

- Layar **Form Pengajuan** (sakit/cuti: cari & pilih karyawan, tab Semua/Cuti/Sakit/Perlu Review, cari) dan
  **Input & Persetujuan Lembur** (grid pilih massal, estimasi upah, alasan + manual, filter status/tanggal) — markup
  dari `legacy/index.html`. Backend `backend/src/requests.js`, endpoint `/api/leaves`, `/api/overtime`,
  `/api/{leaves|overtime}/:id/decision`. 59/59 tes (4 tes baru: rumus upah, alur 2 tahap, Setujui Langsung, tolak,
  validasi, hak akses, isolasi gudang).
- Aturan dipertahankan persis: pending (Menunggu SPV) → pending_manager (Menunggu Manager) → approved; Manager boleh
  "Setujui Langsung" (SPV tercatat "Disetujui Langsung (MANAGER)"); teks penyetuju `NAMA (PERAN)`; pesan hasil sama
  dengan alert lama. Upah: Hari Kerja ≥ 5 jam dipotong 1 jam istirahat, 4 jam = Rp 125.000 (pro-rata), Hari Libur flat
  Rp 120.000, lewat tengah malam dihitung. Admin tetap bisa menyetujui (izin bawaan admin = semua, seperti legacy).
- **Diperketat (server):** nama penyetuju & nominal upah dihitung server (tidak dari client); karyawan harus ada & aktif
  di gudang sesi; tanggal selesai cuti tidak boleh sebelum tanggal mulai; Tolak hanya untuk pengajuan yang masih
  menunggu (SPV hanya "Menunggu SPV") — legacy secara teknis bisa menolak yang sudah disetujui lewat konsol; keputusan
  dikunci per baris (`FOR UPDATE`) agar dua penyetuju tidak bentrok.
- Verifikasi berdampingan (data uji sama di kedua versi: 4 cuti + 4 lembur semua status): selisih piksel cuti 0,5%,
  lembur 0,5%, tabel lembur 0,6%, HP 0,03% — sisanya header/sidebar yang memang diubah & antialiasing huruf.
  Uji fungsi di browser: kirim cuti, Setujui Langsung, estimasi upah berubah saat jam diubah, alert "pilih minimal 1"
  & "alasan manual", ajukan 2 karyawan (Rp 343.750), Tolak, filter status, tombol sembunyikan form — tanpa error konsol.
- Ditemukan saat verifikasi: Tailwind CDN legacy memenangkan kelas yang ditambahkan belakangan oleh JS
  (`lg:col-span-7` di samping `lg:col-span-8`); build biasa tidak → React memasang kelas efektifnya saja.
- Perilaku legacy yang sengaja ditiru: setelah kirim cuti tidak ada pesan (hanya alasan dikosongkan); mencari di grid
  lembur menghapus centang; tombol form lembur berganti teks "Buka Filter"/"Sembunyikan Filter"; tanggal filter lembur
  baru berlaku saat tombol Filter Data / cari / ganti status. Ekspor Excel lembur & tabel laporan cuti/lembur = tahap 6.

## Hasil tahap 6 (15 Nov 2026)

- **6a Dashboard ✅**: `DashboardView.jsx` + `GET /api/dashboard` (`backend/src/reports.js`, port
  `refreshAllDashboardData`). Kartu antrean membuka Cuti/Sakit (tab terpilih) atau Lembur (status Perlu Review, tanggal
  kosong) lalu menggulir ke tabel (`navigateToPendingApproval`). Selisih piksel 0,5–0,75% (animasi + header/sidebar), HP 0,07%.
  60/60 tes. Buku Panduan (Word) = hasil generator legacy disimpan statis `public/docs/BUKU_PANDUAN_WFM_MEDIKA.doc`; kalimat
  usang diperbaiki (Firebase/Google Sheet/"Refresh Data Cloud" → server PostgreSQL; password scanner `medika123` dihapus,
  diganti tombol Scanner 1-klik). Isi lain apa adanya — owner sebaiknya meninjau ulang buku ini.
- **6b-1 Laporan: kerangka + tab Record Absen ✅** (`ReportsView.jsx`, `components/reports/RecordsTab.jsx`,
  `src/lib/attendanceInfo.js`; API `GET /api/reports/attendance`, `POST /api/attendance/manual`, `PUT /api/attendance/:id`,
  `POST /api/attendance/delete`). 61/61 tes. Modal manual/koreksi 0,01%, tabel 0,5%; selisih kepala = tombol "Backup ke
  Google Sheet" yang dihapus. Diperketat: absen manual/koreksi hanya Admin/Manager (`perm_att_edit` legacy tak pernah
  didefinisikan), hapus satuan kini juga butuh `perm_rep_reset_att` (legacy tanpa cek), 1 baris per karyawan per hari
  (absen manual / koreksi ke hari yang sudah terisi ditolak 409), jam pulang harus setelah jam masuk.
- **6b-2 tab Matriks, Jam Kerja, Rekap Pengajuan, Rekap Lembur ✅** (`MatrixTab.jsx` + `src/lib/matrix.js`,
  `WorkHoursTab.jsx`, `RequestReportTabs.jsx`; API `GET /api/reports/{matrix|workhours|leaves|overtime}`,
  `POST /api/reports/{leaves|overtime}/delete`). Copy Matriks (TSV + HTML ke clipboard), ekspor Excel semua tab (nama file &
  kolom sama dengan legacy, matriks dengan sel gabungan per bulan). 62/62 tes. Isi tabel identik dengan legacy (sel
  matriks 1/S, total biaya lembur, KPI jam kerja); selisih piksel hanya tombol "Backup ke Google Sheet" yang dihapus.
- Izin per tab di server: Record `perm_rep_records`, Matriks `perm_rep_matrix`, Jam Kerja `perm_rep_workhours`, Rekap
  Pengajuan `perm_rep_leaves`, Rekap Lembur `perm_rep_ot`; hapus `perm_rep_reset_att` dan hanya gudang yang boleh diakses.
- Teks konfirmasi/berhasil hapus & simpan tidak lagi menyebut "Cloud / Firebase / Google Spreadsheet" (sudah tidak ada).
  Logika legacy: 24920-27460, 25735-26880 (records), 26881-27460 (matrix), 10302-10330 (helper matriks).
- Alat uji: skrip `compare6..9.mjs` / `features7.mjs` di scratchpad sesi; server uji `PG_DATABASE=wfm_test PORT=3009 node --watch-path=src src/index.js`.

## Hasil tahap 7 (15 Nov 2026)

- **Pengaturan Akun & Profil** (`SettingsView.jsx`): ubah nama/telepon/email (nama ikut diperbarui di riwayat presensi,
  cuti, lembur), ganti kata sandi, tema warna sistem (Admin/Manager, berlaku di semua perangkat), font (per perangkat).
- **Pengaturan Suara Notifikasi** (`AudioSettingsModal.jsx`): uji putar, ganti file kustom (maks. 2 MB, hanya audio),
  reset bawaan, suara AI sebut nama (per perangkat). File kustom kini disimpan di server dan otomatis dipakai semua HP
  scanner — panel "Kirim/Tarik Suara ke Cloud" dihapus karena tidak diperlukan lagi.
- **Hak Akses Akun** (`PermissionsView.jsx`, `backend/src/accounts.js`): pilih/cari akun, izinkan/tolak 31 izin, akses
  multi-gudang, preset (Izinkan/Tolak Semua, Supervisor, Manager, Reset Default Role), simpan.
- Semua layar legacy sudah dipindahkan; `PendingView` dihapus. `legacy/` dipindah ke `..\WFM Medika - arsip legacy\`.
- Deploy gate `package_app.py` **lolos** (file wajib, `/health`, security scan, SQL-compat) → `..\WFM Medika.zip`
  (100 file, 1,37 MB). Belum diunggah ke formulir Tech (menunggu owner).
- 64/64 tes. Perbandingan berdampingan: Pengaturan 2,4%, modal Suara 0,9%, Hak Akses 2,9%, HP 0,8% (sisanya data uji,
  emoji preset yang dulu rusak encoding kini benar, badge "Realtime Firebase Sync 24/7" dihapus).
- **Diperketat:** ganti kata sandi di Pengaturan wajib kata sandi saat ini (legacy tidak) & minimal 8 karakter; editor
  hak akses mencegah eskalasi (non-Admin tak bisa memberi izin yang tak dimiliki / mengubah Admin-Manager), hanya gudang
  yang boleh diakses, akun scanner tak bisa diatur; akun baru dari editor memakai `EMPLOYEE_INITIAL_PASSWORD` + wajib ganti.
- Perbedaan disengaja: saat akses hanya 1 gudang, akun tidak dipindah gudang otomatis (legacy memindah bila hanya
  "Akses Gudang MAI" yang diizinkan) — pindah gudang lewat edit data karyawan.

## Tahap 8 — fitur kode live 1 Des 2026 & Supabase (2 Des 2026)

- Proyek ini dipindah dari arsip legacy **14 Nov**; kode live di Vercel (`wfm-siap-upload`, versi `20261201_v2`) masih
  berubah sampai 1 Des. Dibandingkan per fungsi (31 baru, 43 berubah). Hampir semua perubahan = sinkron Supabase/
  Firestore/Realtime/Google Sheets (tidak dipakai di arsitektur baru). Yang dipindahkan:
  - **Konfirmasi Absen Pulang Cepat**: pulang < 4 jam setelah masuk → modal konfirmasi (`EarlyCheckoutModal.jsx`),
    server mengembalikan `kind: 'confirm'`, HP mengirim ulang dengan `confirmEarly: true`. Menggantikan aturan
    "tunggu 1 menit". Enter dari Barcode Gun dikunci selama modal terbuka.
  - **Radius GPS ketat** (tanpa +10 m) dan cache posisi HP **15 detik** (dulu 2 menit).
  - **PDA / Barcode Gun = mode instan tanpa GPS** untuk alat scanner fisik & akun Scanner (ketikan manual tetap ditolak).
  - **NIK otomatis terisi** di form Tambah Karyawan (`GET /api/employees/next-nik`).
  - **Pemberitahuan "Pembaruan Sistem Tersedia"** (`UpdateBanner.jsx`, membaca `public/version.json`; naikkan
    `version` setiap rilis).
- **Cadangan & Ekspor Data** (2 Des 2026, `backend/src/backup.js`, `src/lib/backupExport.js`,
  `components/settings/BackupCard.jsx`): **Download Excel 3-Sheet** (RECORD ABSEN / REKAP PENGAJUAN / REKAP LEMBUR, kolom
  sama dengan kode live, berkas `BACKUP_REKAP_ABSEN_<gudang>_<tgl>.xlsx`) untuk Admin/Manager di Pengaturan dan header
  Laporan (`GET /api/backup/rekap?scope=CURRENT|ALL|MBI|MAI`); **Ekspor Cadangan Database (.json)** khusus Admin
  (`GET /api/backup/export`, tanpa `password_hash`, tanpa sesi). Hanya unduh — **impor .json sengaja tidak ada**.
  Gudang dibatasi `requestWarehouse`/`allowedWarehouses`; setiap ekspor dicatat `securityLog`.
- **Titik & radius GPS lewat peta** (2 Des 2026, keputusan owner: titik tidak lagi dikunci): tombol "Pilih di Peta" di kartu
  GPS (menu Kartu ID) — Leaflet (npm, dimuat lazy) + tile OpenStreetMap (CSP `img-src https://tile.openstreetmap.org`);
  ketuk/geser pin, "Lokasi Saya", tempel koordinat / link Google Maps, radius 10–1000 m. `PUT /api/warehouses/current/location`
  (izin `perm_sys_gps_edit`, gudang via `requestWarehouse`, koordinat harus di wilayah Indonesia). "Daftarkan GPS" = posisi HP
  jadi titik baru; "Input Manual" kini bisa ubah lat/lng; "Cek Jarak GPS" tanpa +10 m (sama dengan server).
- **Radius wajib untuk SEMUA scan** (2 Des 2026, keputusan owner): akun Scanner pos, PDA / Barcode Gun dan Admin tidak lagi
  dibebaskan dari GPS (`gpsRequired()` selalu true). Di luar radius = error **"Di Luar Jangkauan"** (menyebut kartu yang
  di-scan, absen tidak tersimpan); GPS mati = "Lokasi GPS Tidak Terbaca". Notifikasi scan tampil 3 detik + tombol silang.
- **Tidak dipindahkan:** kirim scan/cuti/lembur ke Google Sheets lewat Apps Script dan tarik "RECORD ABSEN" — keputusan
  owner 15 Nov masih berlaku (menunggu keputusan bila tim masih butuh Sheet; usulan: satu arah dari server).
- Database dev sekarang **Supabase** (project baru, Session pooler, TLS terverifikasi `PG_SSL`/`PG_SSL_CA`), skema
  `001` + `002_supabase_lockdown.sql`, data impor dari project lama v2 (195 karyawan, 5.513 presensi, 17 cuti, 20 lembur).
  Aplikasi live di Vercel **masih menulis ke project v2** — ulangi export + import `--replace` di hari peralihan.
- `npm run dev` kini **HTTPS** (sertifikat self-signed, `@vitejs/plugin-basic-ssl`); `DEV_HTTP=1` untuk HTTP.
- 68/68 tes backend (skrip tes kini `"test/*.test.js"`, jalan juga di Node 22 / macOS).

## Sisa untuk owner / Tech

1. Unggah `..\WFM Medika.zip` ke formulir Tech (lihat DEPLOY.md) dan jalankan checklist cutover di DEPLOY.md.
2. Uji kamera HP asli lewat HTTPS (tahap 3).
3. Keputusan lama yang masih terbuka: 4 cuti + 15 lembur yang hanya ada di Firestore; radius GPS MAI 100 vs 30 m.
4. Tinjau isi Buku Panduan (Word) — kalimat usang sudah diperbaiki seperlunya.
5. Opsional: perintah reset password Admin dari server (belum dibuat).

## Catatan penting

- **Membuka `legacy/index.html` di browser tetap menulis ke Firestore produksi** (sinkron otomatis aplikasi lama).
  Pakai profil browser terpisah, jangan login dengan akun asli / menekan tombol simpan di sana.
- Password karyawan di aplikasi lama tersimpan sebagai teks biasa (Supabase, Firestore, localStorage). Di PostgreSQL
  hanya hash bcrypt. File export di `..\WFM Medika - arsip data\` tetap berisi teks biasa — simpan baik-baik / hapus
  setelah cutover.
- Isi ulang database dev dari export: `cd backend && node scripts/import-legacy.js "<folder export>" --replace`.
  Export baru (hanya membaca): lihat komentar di `backend/scripts/export-legacy.js`.

## Cara jalan di laptop

```bash
npm run dev:db        # PostgreSQL 127.0.0.1:5435 + Adminer http://127.0.0.1:8084 (docker/.env)
npm run dev           # Vite https://localhost:5175 (+ https://<IP-laptop>:5175 dari HP) + API Node :3005 (backend/.env)
# atau bentuk produksi penuh:
docker compose up -d --build   # http://localhost:3030
```

## Letak hal penting

| Apa | Di mana |
|---|---|
| Aplikasi lama (acuan, di luar proyek) | `..\WFM Medika - arsip legacy\index.html` |
| Frontend React | `src/` |
| Backend Node.js | `backend/src/` |
| Skema PostgreSQL | `database/postgres/001_schema.sql` |
| Login, sesi, hak akses | `backend/src/auth.js`, `backend/src/permissions.js` |
| Ekspor / impor data lama | `backend/scripts/export-legacy.js`, `import-legacy.js`, `legacy/normalize.js` |
| Deploy untuk Tech | `DEPLOY.md`, `app.manifest.yaml`, `.env.default` |
| Arsip Gemini / data | `..\WFM Medika - arsip gemini\`, `..\WFM Medika - arsip data\` |
