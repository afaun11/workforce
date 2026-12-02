// Tes mesin hak akses (port getDefaultPermissions / hasPermission / canAccessMultiWarehouse dari legacy/index.html).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSION_KEYS, hasPermission, effectivePermissions, isAllowedToLogin, allowedWarehouses, withLoginOverrides, canAccessMultiWarehouse,
} from '../src/permissions.js';

const u = (o) => ({ id: 'x', nik: 'MBI26-001', warehouse: 'MBI', role: 'staff', permissions: null, ...o });

test('daftar izin tanpa fitur yang dihapus (Firebase / Google Sheets)', () => {
  assert.equal(PERMISSION_KEYS.length, 31);
  assert.ok(!PERMISSION_KEYS.includes('perm_sys_cloud_sync'));
  assert.ok(!PERMISSION_KEYS.includes('perm_sys_gsheet_backup'));
});

test('admin: semua izin, tapi dikunci ke gudangnya sendiri saat login', () => {
  const admin = withLoginOverrides(u({ nik: 'ADM-MAI', role: 'admin', warehouse: 'MAI' }));
  const p = effectivePermissions(admin);
  assert.equal(p.perm_emp_delete, true);
  assert.equal(p.perm_sys_manage_permissions, true);
  assert.equal(p.perm_wh_switch, false);
  assert.equal(p.perm_wh_mbi, false);
  assert.equal(p.perm_wh_mai, true);
  assert.deepEqual(allowedWarehouses(u({ nik: 'ADM-MAI', role: 'admin', warehouse: 'MAI' })), ['MAI']);
});

test('manager: approve final + multi-gudang, bukan approve tahap 1', () => {
  const m = u({ nik: 'MGR001', role: 'manager' });
  assert.equal(hasPermission(m, 'perm_approve_leave_mgr'), true);
  assert.equal(hasPermission(m, 'perm_approve_leave_spv'), false);
  assert.equal(hasPermission(m, 'perm_wh_switch'), true);
  assert.deepEqual(allowedWarehouses(m), ['MBI', 'MAI']);
});

test('supervisor: approve tahap 1, kelola izin; coordinator: input lembur, tidak approve', () => {
  const spv = u({ role: 'supervisor' });
  assert.equal(hasPermission(spv, 'perm_approve_ot_spv'), true);
  assert.equal(hasPermission(spv, 'perm_sys_manage_permissions'), true);
  assert.equal(hasPermission(spv, 'perm_emp_delete'), false);
  const coord = u({ role: 'coordinator' });
  assert.equal(hasPermission(coord, 'perm_submit_batch_ot'), true);
  assert.equal(hasPermission(coord, 'perm_approve_ot_spv'), false);
  assert.equal(hasPermission(coord, 'perm_emp_add'), false);
});

test('izin eksplisit menang atas bawaan peran', () => {
  const coord = u({ role: 'coordinator', permissions: { perm_emp_delete: true, perm_rep_matrix: false } });
  assert.equal(hasPermission(coord, 'perm_emp_delete'), true);
  assert.equal(hasPermission(coord, 'perm_rep_matrix'), false);
});

test('multi-gudang dari accessible_warehouses (> 1 gudang)', () => {
  const spv = u({ role: 'supervisor', accessible_warehouses: ['MBI', 'MAI'] });
  assert.equal(canAccessMultiWarehouse(spv), true);
  assert.deepEqual(allowedWarehouses(spv), ['MBI', 'MAI']);
  assert.deepEqual(allowedWarehouses(u({ role: 'supervisor' })), ['MBI']);
});

test('login: staff murni ditolak; staff dengan izin modul eksplisit boleh; scanner tanpa izin apa pun', () => {
  assert.equal(isAllowedToLogin(u({})), false);
  assert.equal(isAllowedToLogin(u({ permissions: { perm_rep_records: true } })), true);
  assert.equal(isAllowedToLogin(u({ permissions: { perm_rep_records: false } })), false);
  const scanner = u({ nik: 'ABSEN-MBI', role: 'scanner' });
  assert.equal(isAllowedToLogin(scanner), true);
  assert.ok(Object.values(effectivePermissions(scanner)).every((v) => v === false));
  assert.deepEqual(allowedWarehouses(scanner), ['MBI']);
});
