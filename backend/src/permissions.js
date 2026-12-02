// =====================================================================================================
// permissions.js — mesin hak akses, port dari legacy/index.html:
//   PERMISSION_DEFINITIONS, getDefaultPermissions(), hasPermission(), canAccessMultiWarehouse(),
//   isUserAllowedToLogin(), isUser{Admin,Manager,Supervisor,Coordinator,Scanner}().
// Urutan penentuan izin (sama dengan aplikasi lama):
//   1. izin eksplisit di users.permissions (true/false) — prioritas tertinggi
//   2. aturan khusus peran (SPV approve tahap 1, Manager approve final, Coordinator input lembur/izin, multi-gudang)
//   3. bawaan peran (getDefaultPermissions)
// Peran diambil dari kolom role (data impor sudah bersih). Aplikasi lama juga menebak dari NIK/ID/nama
// (mis. NIK diawali "ADM"/"MGR"/"ABSEN"); di sini hanya NIK sistem bawaan yang ikut dicek.
// =====================================================================================================

export const PERMISSION_DEFINITIONS = [
  {
    category: 'Cakupan Gudang & Switcher',
    icon: 'warehouse',
    items: [
      { key: 'perm_wh_mbi', label: 'Akses Gudang MBI', desc: 'Izin melihat dan mengelola operasional di Gudang MBI' },
      { key: 'perm_wh_mai', label: 'Akses Gudang MAI', desc: 'Izin melihat dan mengelola operasional di Gudang MAI' },
      { key: 'perm_wh_switch', label: 'Akses Multi-Gudang (Kelola MBI & MAI)', desc: 'Beri izin akun untuk berpindah dan mengelola operasional di kedua gudang secara penuh (termasuk approve cuti & lembur di MBI & MAI)' },
    ],
  },
  {
    category: 'Manajemen Karyawan',
    icon: 'users',
    items: [
      { key: 'perm_emp_view', label: 'Lihat Data Karyawan', desc: 'Membuka tabel dan mencari data seluruh karyawan' },
      { key: 'perm_emp_add', label: 'Tambah Karyawan Manual', desc: 'Menambahkan akun karyawan baru satu per satu' },
      { key: 'perm_emp_edit', label: 'Edit Data & Outsource', desc: 'Mengubah NIK, nama, vendor/outsource, dan bagian karyawan' },
      { key: 'perm_emp_delete', label: 'Hapus Karyawan', desc: 'Menghapus akun karyawan satuan atau centang massal' },
      { key: 'perm_emp_upload_excel', label: 'Upload Master Data Excel', desc: 'Mengimpor data karyawan secara massal dari file Excel' },
      { key: 'perm_emp_download_excel', label: 'Download Master / Template Excel', desc: 'Mengunduh file Excel master data karyawan' },
      { key: 'perm_emp_reset_all', label: 'Reset Semua Data Karyawan', desc: 'Mengosongkan total seluruh data karyawan gudang' },
    ],
  },
  {
    category: 'Approval & Persetujuan (Sakit, Cuti, Lembur)',
    icon: 'check-circle',
    items: [
      { key: 'perm_approve_leave_spv', label: 'Approve Cuti/Sakit Tahap 1 (SPV)', desc: 'Menyetujui pengajuan sakit/cuti untuk diteruskan ke Manager' },
      { key: 'perm_approve_leave_mgr', label: 'Approve Cuti/Sakit Tahap 2 (Manager)', desc: 'Persetujuan final pengajuan sakit/cuti karyawan' },
      { key: 'perm_approve_ot_spv', label: 'Approve Lembur Tahap 1 (SPV)', desc: 'Menyetujui nominal dan jam lembur ke tahap Manager' },
      { key: 'perm_approve_ot_mgr', label: 'Approve Lembur Tahap 2 (Manager)', desc: 'Persetujuan final pengajuan upah lembur karyawan' },
      { key: 'perm_reject_submission', label: 'Tolak Pengajuan & Lembur', desc: 'Berhak menolak pengajuan izin, sakit, cuti, atau lembur' },
    ],
  },
  {
    category: 'Input Pengajuan & Lembur',
    icon: 'file-plus',
    items: [
      { key: 'perm_submit_batch_ot', label: 'Input Lembur Massal (Batch)', desc: 'Mengajukan daftar lembur karyawan sekaligus' },
      { key: 'perm_submit_leave_staff', label: 'Input Form Sakit / Izin / Cuti', desc: 'Mengajukan permohonan izin, sakit, atau cuti' },
    ],
  },
  {
    category: 'Laporan & Rekapitulasi',
    icon: 'bar-chart-3',
    items: [
      { key: 'perm_rep_records', label: 'Lihat Record Absen Harian', desc: 'Membuka riwayat scan jam masuk dan pulang harian' },
      { key: 'perm_rep_matrix', label: 'Lihat Matriks Kehadiran', desc: 'Membuka tabel matriks kehadiran bulanan' },
      { key: 'perm_rep_workhours', label: 'Lihat Rekap Jam Kerja', desc: 'Membuka kalkulasi durasi jam kerja karyawan' },
      { key: 'perm_rep_leaves', label: 'Lihat Rekap Sakit & Cuti', desc: 'Membuka rekapitulasi seluruh pengajuan izin & sakit' },
      { key: 'perm_rep_ot', label: 'Lihat Rekap Lembur & Biaya', desc: 'Membuka rekap upah dan jam lembur operasional' },
      { key: 'perm_rep_copy_matrix', label: 'Salin Matriks (WhatsApp/Clipboard)', desc: 'Menyalin teks tabel matriks untuk dikirim ke chat' },
      { key: 'perm_rep_download_excel', label: 'Download Laporan Excel', desc: 'Mengekspor laporan record absen & lembur ke Excel' },
      { key: 'perm_rep_reset_att', label: 'Reset Riwayat Absensi', desc: 'Menghapus total riwayat scan absensi gudang' },
    ],
  },
  {
    category: 'Cetak & Kartu ID Karyawan',
    icon: 'contact',
    items: [
      { key: 'perm_idcard_single', label: 'Cetak / Unduh Kartu ID Satuan', desc: 'Mencetak atau mengunduh 1 kartu ID ber-QR' },
      { key: 'perm_idcard_batch_a4', label: 'Cetak Lembar Massal A4', desc: 'Mencetak kartu ID seluruh karyawan di lembar A4' },
      { key: 'perm_idcard_qr_location', label: 'QR Barcode Lokasi Gudang', desc: 'Melihat dan mencetak QR Code titik koordinat absensi' },
    ],
  },
  {
    // Aplikasi lama juga punya perm_sys_cloud_sync & perm_sys_gsheet_backup (Firebase / Google Sheets).
    // Keduanya dihapus bersama fiturnya (keputusan owner 2026-11-15); nilainya di data lama diabaikan.
    category: 'Sistem & GPS',
    icon: 'settings',
    items: [
      { key: 'perm_sys_gps_edit', label: 'Ubah Titik Koordinat GPS', desc: 'Memperbarui titik lintang & bujur absensi gudang' },
      { key: 'perm_sys_audio_settings', label: 'Pengaturan Suara Presensi', desc: 'Mengatur berkas audio notifikasi suara scan' },
      { key: 'perm_sys_manage_permissions', label: 'Kelola Hak Akses Akun', desc: 'Berhak membuka menu ini dan mengatur izin akun lain' },
    ],
  },
];

export const PERMISSION_KEYS = PERMISSION_DEFINITIONS.flatMap((c) => c.items.map((i) => i.key));
const KEY_SET = new Set(PERMISSION_KEYS);
export const isPermissionKey = (k) => KEY_SET.has(k);

const SYSTEM_NIK = { admin: ['ADM001', 'ADM-MAI'], manager: ['MGR001'], scanner: ['ABSEN-MBI', 'ABSEN-MAI'] };
const role = (u) => String(u?.role ?? '').toLowerCase().trim();
const nik = (u) => String(u?.nik ?? '').toUpperCase().trim();

export const isAdmin = (u) => !!u && (role(u) === 'admin' || role(u) === 'superadmin' || SYSTEM_NIK.admin.includes(nik(u)));
export const isManager = (u) => !!u && !isAdmin(u) && (role(u).includes('manager') || SYSTEM_NIK.manager.includes(nik(u)));
export const isScanner = (u) => !!u && (role(u) === 'scanner' || nik(u).startsWith('ABSEN'));
export const isSupervisor = (u) => !!u && !isAdmin(u) && !isManager(u) && (role(u).includes('supervisor') || role(u) === 'spv');
export const isCoordinator = (u) =>
  !!u && !isAdmin(u) && !isManager(u) && /coordinator|koordinator|cordinator/.test(role(u));

/** Izin eksplisit yang tersimpan (hanya kunci yang dikenal, hanya boolean). */
function explicitPerms(u) {
  const p = u?.permissions;
  if (!p || typeof p !== 'object') return {};
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => KEY_SET.has(k) && typeof v === 'boolean'));
}

const accessibleList = (u) => (Array.isArray(u?.accessible_warehouses) ? u.accessible_warehouses : []);

/** canAccessMultiWarehouse() */
export function canAccessMultiWarehouse(u) {
  if (!u || isScanner(u)) return false;
  const ex = explicitPerms(u);
  if (typeof ex.perm_wh_switch === 'boolean') return ex.perm_wh_switch;
  if (u.is_multi_warehouse === false) return false;
  if (u.is_multi_warehouse === true || u.warehouse === 'ALL' || accessibleList(u).length > 1) return true;
  return isAdmin(u) || isManager(u);
}

/** getDefaultPermissions() */
export function defaultPermissions(u) {
  const perms = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, false]));
  if (!u) return perms;
  if (isAdmin(u)) return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true]));
  if (isManager(u)) {
    for (const k of PERMISSION_KEYS) perms[k] = true;
    perms.perm_approve_leave_spv = false; // Manager = persetujuan final
    perms.perm_approve_ot_spv = false;
    return perms;
  }
  const r = role(u);
  const spv = r === 'supervisor' || r.includes('supervisor');
  const coord = r === 'coordinator' || r.includes('coordinator') || r.includes('cordinator');
  if (spv || coord) {
    const multi = u.is_multi_warehouse === true || u.warehouse === 'ALL' || accessibleList(u).length > 1;
    Object.assign(perms, {
      perm_wh_mbi: u.warehouse === 'MBI' || !u.warehouse || multi,
      perm_wh_mai: u.warehouse === 'MAI' || multi,
      perm_wh_switch: multi,
      perm_emp_view: true,
      perm_emp_add: spv,
      perm_emp_edit: spv,
      perm_emp_download_excel: true,
      perm_approve_leave_spv: spv,
      perm_approve_ot_spv: spv,
      perm_reject_submission: spv,
      perm_submit_batch_ot: true,
      perm_submit_leave_staff: true,
      perm_rep_records: true,
      perm_rep_matrix: true,
      perm_rep_workhours: true,
      perm_rep_leaves: true,
      perm_rep_ot: true,
      perm_rep_copy_matrix: true,
      perm_rep_download_excel: true,
      perm_idcard_single: true,
      perm_idcard_batch_a4: true,
      perm_idcard_qr_location: true,
      perm_sys_manage_permissions: spv,
    });
    return perms;
  }
  if (isScanner(u)) return perms;
  // Staff biasa
  perms.perm_wh_mbi = u.warehouse === 'MBI' || !u.warehouse;
  perms.perm_wh_mai = u.warehouse === 'MAI';
  perms.perm_submit_leave_staff = true;
  perms.perm_idcard_single = true;
  return perms;
}

/** hasPermission() */
export function hasPermission(u, key) {
  if (!u || !KEY_SET.has(key)) return false;
  const ex = explicitPerms(u);
  if (typeof ex[key] === 'boolean') return ex[key];
  if (isSupervisor(u) && ['perm_approve_leave_spv', 'perm_approve_ot_spv', 'perm_reject_submission'].includes(key)) return true;
  if (isManager(u) && ['perm_approve_leave_mgr', 'perm_approve_ot_mgr', 'perm_reject_submission', 'perm_wh_switch', 'perm_wh_mbi', 'perm_wh_mai'].includes(key)) return true;
  if (isCoordinator(u) && ['perm_submit_batch_ot', 'perm_submit_leave_staff', 'perm_rep_records', 'perm_rep_matrix'].includes(key)) return true;
  if (canAccessMultiWarehouse(u) && ['perm_wh_switch', 'perm_wh_mbi', 'perm_wh_mai'].includes(key)) return true;
  return !!defaultPermissions(u)[key];
}

/** Semua izin efektif (untuk dikirim ke frontend — frontend hanya menyembunyikan, server tetap mengecek). */
export function effectivePermissions(u) {
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, hasPermission(u, k)]));
}

/** isUserAllowedToLogin(): staff murni tanpa izin modul eksplisit tidak boleh login (absen lewat scanner). */
export function isAllowedToLogin(u) {
  if (!u) return false;
  if (isAdmin(u) || isManager(u) || isSupervisor(u) || isCoordinator(u) || isScanner(u)) return true;
  return Object.values(explicitPerms(u)).some((v) => v === true);
}

/** isManagementSystemAccount(): akun sistem tidak diblokir oleh status nonaktif. */
export function isManagementSystemAccount(u) {
  if (!u) return false;
  return isAdmin(u) || isManager(u) || isScanner(u) || role(u) === 'manager';
}

/**
 * Penyesuaian saat login (aplikasi lama handleLogin, jalur admin): admin selalu dikunci ke gudangnya sendiri —
 * perm_wh_switch dipaksa false dan perm_wh_mbi/mai mengikuti gudang admin, apa pun yang tersimpan.
 * Dipakai untuk SEMUA pengecekan izin pada sesi (bukan disimpan ke DB).
 */
export function withLoginOverrides(u) {
  if (!u || !isAdmin(u)) return u;
  return {
    ...u,
    accessible_warehouses: [u.warehouse],
    permissions: {
      ...(u.permissions ?? {}),
      perm_wh_mbi: u.warehouse === 'MBI',
      perm_wh_mai: u.warehouse === 'MAI',
      perm_wh_switch: false,
    },
  };
}

/**
 * Gudang yang boleh dibuka user ini. Aplikasi lama (handleLogin): hanya Manager / akun multi-gudang yang memakai
 * gudang pilihan di layar login; akun lain (termasuk admin) selalu dikunci ke gudangnya sendiri.
 */
export function allowedWarehouses(u) {
  if (!u) return [];
  const eff = withLoginOverrides(u);
  if (isManager(eff) || canAccessMultiWarehouse(eff)) return ['MBI', 'MAI'];
  return [u.warehouse];
}
