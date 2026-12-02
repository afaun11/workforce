// Router API (/api/*). Semua endpoint baru WAJIB lewat validasi input server-side, query berparameter (Knex),
// dan pengecekan akses di server (authenticate -> blockScanner/requirePasswordChanged -> requirePermission).
//
// Tahap 1: login & sesi. Endpoint data (karyawan, presensi, cuti, lembur, laporan) menyusul per tahap
// (lihat STATUS_MIGRASI_DAN_GO_LIVE.md) — pasang `authenticate, requirePasswordChanged` dan, kecuali presensi, `blockScanner`.
import express from 'express';
import { HttpError } from './http.js';
import { getDb } from './config.js';
import {
  authenticate, blockScanner, changePassword, hasCapability, login, logout, me, requestWarehouse, requireCapability, requirePasswordChanged, requirePermission,
  scannerLogin, switchWarehouse,
} from './auth.js';
import {
  addEmployee, deleteAllEmployees, deleteEmployees, importEmployees, listEmployees, parseEmployeeBody, setStatus, setWarehouseLocation, setWarehouseRadius,
  nextNik, updateEmployee,
} from './employees.js';
import { allowedWarehouses, isAdmin } from './permissions.js';
import { securityLog } from './security_log.js';
import { GPS_TOLERANCE_M, gpsRequired, parseScanBody, processScan, todayRecords } from './attendance.js';
import {
  createLeave, createOvertimeBatch, decide, deleteRequests, listLeaves, listOvertime, parseLeaveBody, parseOvertimeBody,
} from './requests.js';
import {
  addManualAttendance, dashboardSummary, deleteAttendance, editAttendance, listAttendanceRecords, matrixData, parseAttendanceForm, reportEmployees,
} from './reports.js';
import { getSounds, resetSound, setSound, setTheme, updateOwnProfile } from './settings.js';
import { listPermissionAccounts, saveUserPermissions } from './accounts.js';
import { backupWarehouses, fullBackup, rekapData } from './backup.js';

/** Bungkus handler async: hasil objek -> JSON, error -> errorHandler. */
const handle = (fn) => async (req, res, next) => {
  try {
    res.json(await fn(req, res));
  } catch (err) {
    next(err);
  }
};

export function mountApi(app) {
  const api = express.Router();
  // Batas body JSON: 5 MB khusus impor Excel karyawan, 1 MB untuk endpoint lain
  const jsonSmall = express.json({ limit: '1mb' });
  const jsonLarge = express.json({ limit: '5mb' });
  api.use((req, res, next) => (req.path === '/employees/import' || req.path.startsWith('/sound-settings/') ? jsonLarge : jsonSmall)(req, res, next));

  // ---- Pengaturan tampilan (publik: dibutuhkan layar login sebelum ada sesi) ----
  // Tema warna sistem diatur Admin/Manager (menu Pengaturan, tahap 7). Hanya nilai allowlist yang dikirim.
  api.get('/ui-settings', handle(async () => {
    const row = await getDb()('app_settings').where({ key: 'app_theme' }).first();
    const theme = ['navy', 'emerald', 'indigo'].includes(row?.value) ? row.value : 'navy';
    return { ok: true, theme };
  }));

  api.put('/ui-settings', authenticate, requirePasswordChanged, blockScanner, requireCapability(), handle(async (req) => {
    const theme = await setTheme(String(req.body?.theme ?? ''), req.user.name);
    securityLog('app_theme_changed', req, { theme });
    return { ok: true, theme };
  }));

  // ---- Auth (publik) ----
  api.post('/auth/login', handle(login));
  api.post('/auth/scanner-login', handle((req) => scannerLogin(req)));

  // ---- Auth (butuh sesi) ----
  api.get('/auth/me', authenticate, handle(me));
  api.post('/auth/logout', authenticate, handle(logout));
  api.post('/auth/change-password', authenticate, handle(changePassword));
  api.post('/auth/switch-warehouse', authenticate, handle(switchWarehouse));

  // ---- Presensi scan (tahap 3). Semua akun yang login boleh (termasuk Scanner pos), gudang = gudang aktif sesi ----
  const att = [authenticate, requirePasswordChanged];
  api.get('/attendance/scan-config', ...att, handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const wh = await getDb()('warehouses').where({ code: warehouse }).first();
    const radius = Number(wh?.radius_m) > 0 ? Number(wh.radius_m) : 100;
    return {
      ok: true,
      warehouse,
      radius,
      // Titik gudang dipakai HP hanya untuk memutuskan apakah posisi boleh di-cache; keputusan akhir di server.
      lat: Number.isFinite(wh?.lat) ? wh.lat : null,
      lng: Number.isFinite(wh?.lng) ? wh.lng : null,
      allowed: radius + GPS_TOLERANCE_M,
      gpsRequired: { camera: gpsRequired({ actor: req.user, method: 'camera', code: '' }), gun: gpsRequired({ actor: req.user, method: 'gun', code: '' }) },
      gpsConfigured: Number.isFinite(wh?.lat) && Number.isFinite(wh?.lng),
    };
  }));
  api.post('/attendance/scan', ...att, handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const input = parseScanBody(req.body);
    const result = await processScan({ actor: req.user, warehouse, ...input });
    return { ok: true, result };
  }));
  api.get('/attendance/today', ...att, handle(async (req) => {
    const warehouse = requestWarehouse(req);
    return { ok: true, warehouse, records: await todayRecords(warehouse) };
  }));
  // ---- Karyawan & ID Card (tahap 4) — pola aplikasi lama: Admin / Manager / izin terkait. Akun scanner ditolak ----
  const staff = [authenticate, requirePasswordChanged, blockScanner];
  api.get('/employees', ...staff, requireCapability('perm_emp_view', 'perm_emp_add', 'perm_idcard_single', 'perm_idcard_batch_a4', 'perm_idcard_qr_location'),
    handle(async (req) => {
      const warehouse = requestWarehouse(req, req.query.warehouse);
      return { ok: true, warehouse, employees: await listEmployees(warehouse) };
    }));
  // openAddEmployeeModal() (kode live 1 Des 2026): kolom NIK langsung terisi NIK berikutnya.
  api.get('/employees/next-nik', ...staff, requireCapability('perm_emp_add'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const niks = (await getDb()('users').where({ warehouse }).select('nik')).map((r) => r.nik);
    return { ok: true, nik: nextNik(niks, warehouse) };
  }));
  api.post('/employees', ...staff, requireCapability('perm_emp_add'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const result = await addEmployee(warehouse, parseEmployeeBody(req.body, { actor: req.user }));
    securityLog('employee_added', req, { target: result.employee.id, warehouse });
    return { ok: true, ...result };
  }));
  api.put('/employees/:id', ...staff, requireCapability('perm_emp_edit'), handle(async (req) => {
    const input = parseEmployeeBody(req.body, { forEdit: true, actor: req.user });
    const employee = await updateEmployee(String(req.params.id).slice(0, 100), input, { actorWarehouses: allowedWarehouses(req.rawUser) });
    securityLog('employee_updated', req, { target: employee.id, role: employee.role, password_reset: !!input.password });
    return { ok: true, employee };
  }));
  api.post('/employees/status', ...staff, requireCapability('perm_emp_edit'), handle(async (req) => {
    const r = await setStatus(req.body, allowedWarehouses(req.rawUser));
    securityLog('employee_status', req, { count: r.changed, status: r.status });
    return { ok: true, ...r };
  }));
  api.post('/employees/delete', ...staff, requireCapability('perm_emp_delete'), handle(async (req) => {
    const r = await deleteEmployees(req.body, allowedWarehouses(req.rawUser));
    securityLog('employee_deleted', req, { count: r.deleted });
    return { ok: true, deleted: r.deleted };
  }));
  api.post('/employees/reset-all', ...staff, requireCapability('perm_emp_reset_all'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const r = await deleteAllEmployees(warehouse);
    securityLog('employee_reset_all', req, { warehouse, count: r.deleted });
    return { ok: true, ...r };
  }));
  api.post('/employees/import', ...staff, requireCapability('perm_emp_upload_excel'), handle(async (req) => {
    const warehouse = requestWarehouse(req, req.body?.warehouse);
    const r = await importEmployees(warehouse, req.body);
    securityLog('employee_import', req, { warehouse, mode: r.mode, added: r.added, updated: r.updated, removed: r.removed });
    return { ok: true, warehouse, ...r };
  }));

  // ---- Titik & radius GPS gudang (kotak di layar Kartu ID) ----
  api.get('/warehouses/current', ...staff, handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const wh = await getDb()('warehouses').where({ code: warehouse }).first();
    return { ok: true, warehouse: { code: wh.code, name: wh.name, lat: wh.lat, lng: wh.lng, radius: wh.radius_m, canEdit: hasCapability(req.user, 'perm_sys_gps_edit') } };
  }));
  api.put('/warehouses/current/radius', ...staff, requireCapability('perm_sys_gps_edit'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const wh = await setWarehouseRadius(warehouse, req.body?.radius, req.rawUser.name);
    securityLog('gps_radius_changed', req, { warehouse, radius: wh.radius_m });
    return { ok: true, warehouse: { code: wh.code, name: wh.name, lat: wh.lat, lng: wh.lng, radius: wh.radius_m, canEdit: true } };
  }));
  api.put('/warehouses/current/location', ...staff, requireCapability('perm_sys_gps_edit'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const wh = await setWarehouseLocation(warehouse, req.body, req.rawUser.name);
    securityLog('gps_location_changed', req, { warehouse, radius: wh.radius_m });
    return { ok: true, warehouse: { code: wh.code, name: wh.name, lat: wh.lat, lng: wh.lng, radius: wh.radius_m, canEdit: true } };
  }));

  // ---- Dashboard (tahap 6): angka ringkas gudang aktif; akun scanner ditolak ----
  api.get('/dashboard', ...staff, handle(async (req) => {
    const warehouse = requestWarehouse(req);
    return { ok: true, warehouse, ...(await dashboardSummary(warehouse)) };
  }));

  // ---- Laporan: Record Absen (tahap 6). Lihat = perm_rep_records; absen manual / koreksi = Admin/Manager
  //      (legacy perm_att_edit tidak pernah didefinisikan); hapus = perm_rep_reset_att ----
  api.get('/reports/attendance', ...staff, requireCapability('perm_rep_records'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const r = await listAttendanceRecords(warehouse, req.query);
    return { ok: true, warehouse, ...r, employees: await reportEmployees(warehouse) };
  }));
  api.get('/reports/matrix', ...staff, requireCapability('perm_rep_matrix'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    return { ok: true, warehouse, ...(await matrixData(warehouse, req.query)), employees: await reportEmployees(warehouse) };
  }));
  api.get('/reports/workhours', ...staff, requireCapability('perm_rep_workhours'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    return { ok: true, warehouse, ...(await listAttendanceRecords(warehouse, req.query)), employees: await reportEmployees(warehouse) };
  }));
  api.get('/reports/leaves', ...staff, requireCapability('perm_rep_leaves'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    return { ok: true, warehouse, ...(await listLeaves(warehouse, { withEmployees: false })), employees: await reportEmployees(warehouse) };
  }));
  api.get('/reports/overtime', ...staff, requireCapability('perm_rep_ot'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    return { ok: true, warehouse, ...(await listOvertime(warehouse, { withEmployees: false })), employees: await reportEmployees(warehouse) };
  }));
  for (const [path, kind] of [['leaves', 'leave'], ['overtime', 'overtime']]) {
    api.post(`/reports/${path}/delete`, ...staff, requireCapability('perm_rep_reset_att'), handle(async (req) => {
      const deleted = await deleteRequests(kind, allowedWarehouses(req.rawUser), req.body?.ids);
      securityLog(`${kind}_deleted`, req, { count: deleted });
      return { ok: true, deleted };
    }));
  }
  api.post('/attendance/manual', ...staff, requireCapability('perm_att_edit'), handle(async (req) => {
    const warehouse = requestWarehouse(req, req.body?.warehouse);
    const r = await addManualAttendance(warehouse, parseAttendanceForm(req.body, { manual: true }), req.user.name);
    securityLog('attendance_manual_added', req, { target: r.id, warehouse });
    return { ok: true, ...r };
  }));
  api.put('/attendance/:id', ...staff, requireCapability('perm_att_edit'), handle(async (req) => {
    const id = String(req.params.id).slice(0, 120);
    const r = await editAttendance(allowedWarehouses(req.rawUser), id, parseAttendanceForm(req.body, { manual: false }));
    securityLog('attendance_corrected', req, { target: id, warehouse: r.warehouse });
    return { ok: true };
  }));
  api.post('/attendance/delete', ...staff, requireCapability('perm_rep_reset_att'), handle(async (req) => {
    const deleted = await deleteAttendance(allowedWarehouses(req.rawUser), req.body?.ids);
    securityLog('attendance_deleted', req, { count: deleted });
    return { ok: true, deleted };
  }));

  // ---- Cadangan data (kode live 1 Des 2026): Excel 3-Sheet = Admin/Manager; cadangan lengkap (.json) = Admin saja.
  //      Hanya unduh — impor cadangan sengaja tidak ada (data tunggal di PostgreSQL). ----
  api.get('/backup/rekap', ...staff, requireCapability(), handle(async (req) => {
    const warehouses = backupWarehouses(req, req.query.scope);
    securityLog('backup_rekap_exported', req, { warehouses: warehouses.join(',') });
    return { ok: true, generatedAt: new Date().toISOString(), warehouses: await rekapData(warehouses) };
  }));
  api.get('/backup/export', ...staff, handle(async (req) => {
    if (!isAdmin(req.user)) throw new HttpError(403, 'Akses Ditolak: hanya Admin yang dapat mengekspor cadangan database.');
    const warehouses = backupWarehouses(req, req.query.scope);
    securityLog('backup_full_exported', req, { warehouses: warehouses.join(',') });
    return { ok: true, app: 'WFM Medika', format: 1, generatedAt: new Date().toISOString(), data: await fullBackup(warehouses) };
  }));

  // ---- Pengaturan (tahap 7): profil sendiri, suara notifikasi (dibaca semua sesi termasuk scanner) ----
  api.put('/account/profile', ...staff, handle(async (req) => {
    const r = await updateOwnProfile(req.rawUser, req.body);
    securityLog('profile_updated', req, { user_target: req.rawUser.id });
    return { ok: true, profile: r };
  }));
  api.get('/sound-settings', authenticate, requirePasswordChanged, handle(async () => ({ ok: true, sounds: await getSounds() })));
  api.put('/sound-settings/:kind', ...staff, requirePermission('perm_sys_audio_settings'), handle(async (req) => {
    const r = await setSound(String(req.params.kind), req.body, req.user.name);
    securityLog('sound_changed', req, { kind: String(req.params.kind).slice(0, 10) });
    return { ok: true, ...r };
  }));
  api.delete('/sound-settings/:kind', ...staff, requirePermission('perm_sys_audio_settings'), handle(async (req) => {
    await resetSound(String(req.params.kind));
    return { ok: true };
  }));

  api.get('/permissions/accounts', ...staff, requirePermission('perm_sys_manage_permissions'), handle(async (req) => ({ ok: true, ...(await listPermissionAccounts(req.user, req.rawUser)) })));
  api.put('/permissions/:id', ...staff, requirePermission('perm_sys_manage_permissions'), handle(async (req) => {
    const r = await saveUserPermissions(req.user, req.rawUser, req.params.id, req.body);
    securityLog('permissions_changed', req, { user_target: r.id, new_account: r.newAccount });
    return { ok: true, ...r };
  }));

  // ---- Pengajuan Sakit/Cuti & Lembur (tahap 5). Lihat = izin input/approve (legacy applyRolePermissions);
  //      input = isAdmin || isManager || izin input; keputusan = aturan updateLeaveStatus di requests.js ----
  const LEAVE_VIEW = ['perm_submit_leave_staff', 'perm_approve_leave_spv', 'perm_approve_leave_mgr'];
  const OT_VIEW = ['perm_submit_batch_ot', 'perm_approve_ot_spv', 'perm_approve_ot_mgr', 'perm_rep_ot'];
  const reqId = (req) => String(req.params.id).slice(0, 100);
  api.get('/leaves', ...staff, requireCapability(...LEAVE_VIEW), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const canSubmit = hasCapability(req.user, 'perm_submit_leave_staff');
    return { ok: true, warehouse, canSubmit, ...(await listLeaves(warehouse, { withEmployees: canSubmit })) };
  }));
  api.post('/leaves', ...staff, requireCapability('perm_submit_leave_staff'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const id = await createLeave(warehouse, parseLeaveBody(req.body));
    securityLog('leave_submitted', req, { target: id, warehouse });
    return { ok: true, id };
  }));
  api.post('/leaves/:id/decision', ...staff, requireCapability(...LEAVE_VIEW, 'perm_reject_submission'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const r = await decide('leave', warehouse, reqId(req), String(req.body?.action ?? ''), req.user);
    securityLog('leave_decision', req, { target: reqId(req), warehouse, status: r.status });
    return { ok: true, ...r };
  }));
  api.get('/overtime', ...staff, requireCapability(...OT_VIEW), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const canSubmit = hasCapability(req.user, 'perm_submit_batch_ot');
    return { ok: true, warehouse, canSubmit, ...(await listOvertime(warehouse, { withEmployees: canSubmit })) };
  }));
  api.post('/overtime', ...staff, requireCapability('perm_submit_batch_ot'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const r = await createOvertimeBatch(warehouse, parseOvertimeBody(req.body));
    securityLog('overtime_submitted', req, { warehouse, count: r.count });
    return { ok: true, ...r };
  }));
  api.post('/overtime/:id/decision', ...staff, requireCapability(...OT_VIEW, 'perm_reject_submission'), handle(async (req) => {
    const warehouse = requestWarehouse(req);
    const r = await decide('overtime', warehouse, reqId(req), String(req.body?.action ?? ''), req.user);
    securityLog('overtime_decision', req, { target: reqId(req), warehouse, status: r.status });
    return { ok: true, ...r };
  }));

  // Endpoint tidak dikenal di bawah /api selalu 404 JSON (tidak pernah dijawab frontend).
  api.use((req, res, next) => next(new HttpError(404, 'Endpoint tidak ditemukan')));

  app.use('/api', api);
}
