// Aturan menu & perpindahan layar — port applyRolePermissions() dan switchView() dari legacy/index.html.
// Hanya untuk tampilan; server tetap menolak akses yang tidak berhak.

const MANAGEMENT_ROLES = ['coordinator', 'supervisor', 'admin', 'manager'];

/** Hak lihat tiap menu berdasarkan sesi (session.permissions = izin efektif dari server). */
export function menuAccess(session) {
  const p = session?.permissions ?? {};
  const role = String(session?.user?.role ?? 'staff').toLowerCase();
  const isAdmin = role === 'admin' || role === 'superadmin';
  const isScanner = !!session?.isScanner;
  const has = (...keys) => keys.some((k) => p[k] === true);

  const canViewLeaves = isAdmin || has('perm_submit_leave_staff', 'perm_approve_leave_spv', 'perm_approve_leave_mgr');
  const canViewOt = isAdmin || has('perm_submit_batch_ot', 'perm_approve_ot_spv', 'perm_approve_ot_mgr', 'perm_rep_ot');
  const canViewEmp = isAdmin || has('perm_emp_view', 'perm_emp_add');
  const canViewIdCard = isAdmin || has('perm_idcard_single', 'perm_idcard_batch_a4', 'perm_idcard_qr_location');
  const canViewReports = isAdmin || has('perm_rep_records', 'perm_rep_matrix', 'perm_rep_workhours', 'perm_rep_leaves', 'perm_rep_ot');
  const hasAnyAdminMenu = canViewLeaves || canViewOt || canViewEmp || canViewIdCard || canViewReports;
  const isManagement = MANAGEMENT_ROLES.includes(role);

  return {
    isAdmin,
    isScanner,
    isManagement,
    hasAnyAdminMenu,
    dashboard: !isScanner && (hasAnyAdminMenu || isManagement),
    attendance: true,
    leaves: !isScanner && canViewLeaves,
    overtime: !isScanner && canViewOt,
    employees: !isScanner && canViewEmp,
    idcard: !isScanner && canViewIdCard,
    'reports-group': !isScanner && canViewReports,
    permissions: !isScanner && (isAdmin || has('perm_sys_manage_permissions')),
    audio: !isScanner && (isAdmin || has('perm_sys_audio_settings')),
    settings: !isScanner,
  };
}

/** Layar pertama setelah login (loginUserSession): scanner & staff -> Absensi, manajemen -> Dashboard. */
export function defaultView(session) {
  const a = menuAccess(session);
  if (a.isScanner) return 'attendance';
  return a.isManagement ? 'dashboard' : 'attendance';
}

const DENIED = {
  permissions: 'Akses Ditolak: Anda tidak memiliki izin untuk mengelola hak akses akun.',
  employees: 'Akses Ditolak: Anda tidak memiliki izin untuk membuka menu Data Karyawan.',
  leaves: 'Akses Ditolak: Anda tidak memiliki izin untuk mengakses Form Pengajuan Sakit/Cuti.',
  overtime: 'Akses Ditolak: Anda tidak memiliki izin untuk mengakses menu Input & Rekap Lembur.',
  'reports-group': 'Akses Ditolak: Anda tidak memiliki izin untuk mengakses Laporan & Rekap Absensi.',
  idcard: 'Akses Ditolak: Anda tidak memiliki izin untuk mengakses menu Kartu ID Karyawan.',
};

/**
 * switchView(): kembalikan { view, denied } — view tujuan setelah pengecekan izin, denied = pesan "Akses Ditolak"
 * (aplikasi lama menampilkannya dengan alert()).
 */
export function resolveView(session, requested) {
  const a = menuAccess(session);
  if (a.isScanner) return { view: 'attendance', denied: null };
  const fallback = a.isManagement ? 'dashboard' : 'attendance';
  if (DENIED[requested]) {
    return a[requested] ? { view: requested, denied: null } : { view: fallback, denied: DENIED[requested] };
  }
  if (!a.isManagement && requested !== 'attendance' && requested !== 'settings') return { view: 'attendance', denied: null };
  return { view: requested, denied: null };
}

/** Teks navbar (loginUserSession): nama & keterangan di pojok kanan atas. */
export function navbarIdentity(session) {
  const u = session?.user ?? {};
  const role = String(u.role ?? 'staff').toLowerCase();
  if (session?.isScanner) return { name: 'Scanner Presensi Gudang', dept: 'POS SCANNER PRESENSI' };
  if (role === 'manager') return { name: u.name || 'Manager', dept: 'GENERAL MANAGER' };
  return { name: u.name || 'User', dept: `${(u.dept || 'STAFF').toUpperCase()} - ${(u.role || 'STAFF').toUpperCase()}` };
}
