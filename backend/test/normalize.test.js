// Tes normalisasi data lama (port sanitizeAttendanceDatabase / mergeAttendanceArrays dari legacy/index.html).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAttendance, attendanceRow, userFromSupabase, wibDate, parseSafeTimeMs } from '../scripts/legacy/normalize.js';
import { isAdmin, isAllowedToLogin } from '../src/permissions.js';

// Nilai kata sandi CONTOH untuk tes (bukan rahasia asli).
const SAMPLE = { def: 'medika123', own: 'RahasiaSendiri9', vaultOther: 'brankasAdmin', vault: 'BrankasAdminKu', admMbi: 'adminmbi123', admMai: 'adminmai123', none: '' };
const NOW = Date.parse('2026-11-15T10:00:00Z');
const rec = (o) => ({ userNik: 'MBI26-001', userName: 'A', checkInStatus: 'on_time', notes: '', _source: 'supabase', ...o });

test('tanggal = tanggal WIB dari jam masuk', () => {
  assert.equal(wibDate('2026-11-12T17:30:00Z'), '2026-11-13');
  const { records } = normalizeAttendance([rec({ id: 'a1', date: '2026-11-12', checkInTime: '2026-11-12T17:30:00Z' })], { now: NOW });
  assert.equal(records[0].date, '2026-11-13');
});

test('duplikat impor Google Sheet: ID scanner asli dipakai, jam pulang terakhir', () => {
  const { records, stats } = normalizeAttendance([
    rec({ id: 'att-mbi-gs-2026-11-11-MBI26-001-075952', date: '2026-11-11', checkInTime: '2026-11-11T00:59:52.000Z', checkOutTime: null }),
    rec({ id: 'att-mbi-1794358792140', date: '2026-11-11', checkInTime: '2026-11-11T00:59:52.000Z', checkOutTime: '2026-11-11T09:00:13.000Z' }),
  ], { now: NOW });
  assert.equal(records.length, 1);
  assert.equal(stats.merged, 1);
  assert.equal(records[0].id, 'att-mbi-1794358792140');
  assert.equal(records[0].checkOutTime, '2026-11-11T09:00:13.000Z');
});

test('dua tap masuk 3,5-14 jam tanpa pulang -> tap kedua jadi jam pulang', () => {
  const { records } = normalizeAttendance([
    rec({ id: 'x1', date: '2026-11-10', checkInTime: '2026-11-10T01:00:00Z', notes: 'Miss Scan' }),
    rec({ id: 'x2', date: '2026-11-10', checkInTime: '2026-11-10T09:30:00Z' }),
  ], { now: NOW });
  assert.equal(records.length, 1);
  assert.equal(records[0].checkOutTime, '2026-11-10T09:30:00Z');
  assert.equal(records[0].notes, '');
});

test('"Selesai Otomatis" -> jam pulang dikosongkan & ditandai Miss Scan', () => {
  const { records } = normalizeAttendance([
    rec({ id: 'y1', date: '2026-11-01', checkInTime: '2026-11-01T01:00:00Z', checkOutTime: '2026-11-01T09:00:00Z', notes: 'Selesai Otomatis Pulang)' }),
  ], { now: NOW });
  assert.equal(records[0].checkOutTime, null);
  assert.equal(records[0].notes, 'Miss Scan');
});

test('sesi < 18 jam yang belum pulang tidak ditandai Miss Scan', () => {
  const { records } = normalizeAttendance([
    rec({ id: 'z1', date: '2026-11-15', checkInTime: '2026-11-15T01:00:00Z', notes: 'Miss Scan', checkInStatus: 'miss_scan' }),
  ], { now: NOW });
  assert.equal(records[0].notes, '');
  assert.equal(records[0].checkInStatus, 'on_time');
});

test('shift malam lintas hari digabung (4-14 jam)', () => {
  const { records, stats } = normalizeAttendance([
    rec({ id: 'n1', date: '2026-11-09', checkInTime: '2026-11-09T14:35:00Z' }), // 21:35 WIB
    rec({ id: 'n2', date: '2026-11-10', checkInTime: '2026-11-09T23:01:00Z' }), // 06:01 WIB besoknya
  ], { now: NOW });
  assert.equal(stats.crossDayHealed, 1);
  assert.equal(records.length, 1);
  assert.equal(records[0].id, 'n1');
  assert.equal(records[0].checkOutTime, '2026-11-09T23:01:00Z');
});

test('tombstone membuang record non-Supabase, tapi TIDAK record Supabase', () => {
  const deletedIds = new Set(['t1', 't2']);
  const { records, stats } = normalizeAttendance([
    rec({ id: 't1', date: '2026-11-01', checkInTime: '2026-11-01T01:00:00Z', userNik: 'MBI26-002' }),
    rec({ id: 't2', date: '2026-11-01', checkInTime: '2026-11-01T01:00:00Z', userNik: 'MBI26-003', _source: 'rtdb' }),
  ], { deletedIds, now: NOW });
  assert.equal(stats.tombstoned, 1);
  assert.deepEqual(records.map((r) => r.id), ['t1']);
});

test('nama/NIK/dept disamakan dengan master karyawan (userId -> NIK)', () => {
  const users = [{ id: 'u1', nik: 'MBI26-009', name: 'BUDI', dept: 'Picker', outsource: 'Staffinc' }];
  const { records } = normalizeAttendance([rec({ id: 'm1', userId: 'u1', userNik: 'mbi26-9', userName: 'budi s', date: '2026-11-02', checkInTime: '2026-11-02T01:00:00Z' })], { users, now: NOW });
  assert.equal(records[0].userNik, 'MBI26-009');
  assert.equal(records[0].userName, 'BUDI');
  assert.equal(records[0].outsource, 'Staffinc');
});

test('attendanceRow: ISO UTC, jam pulang tidak valid -> null, field sisa ke legacy_extra', () => {
  const row = attendanceRow({ id: 'r1', userNik: 'mbi26-001', date: '2026-11-02', checkInTime: '2026-11-02T01:00:00.000Z', checkOutTime: '-', status: 'x', _docId: 'r1' }, 'MBI');
  assert.equal(row.user_nik, 'MBI26-001');
  assert.equal(row.check_in_time, '2026-11-02T01:00:00.000Z');
  assert.equal(row.check_out_time, null);
  assert.deepEqual(row.legacy_extra, { status: 'x' });
});

test('parseSafeTimeMs menerima "HH.MM" sebagai jam WIB', () => {
  assert.equal(new Date(parseSafeTimeMs('08.15', '2026-11-02')).toISOString(), '2026-11-02T01:15:00.000Z');
});

test('password: bawaan/kosong -> wajib ganti; admin pakai brankas; scanner tanpa password; staff tanpa login', () => {
  const opts = { isAllowedToLogin, isAdmin };
  const coord = userFromSupabase({ id: 'c', nik: 'MBI26-006', name: 'C', warehouse: 'MBI', role: 'coordinator', password: SAMPLE.def, raw_data: {} }, opts);
  assert.deepEqual(coord.passwordPlan, { plain: SAMPLE.def, mustChange: true });
  const spvEmpty = userFromSupabase({ id: 's', nik: 'MBI26-121', name: 'S', warehouse: 'MBI', role: 'supervisor', password: SAMPLE.none, raw_data: {} }, opts);
  assert.deepEqual(spvEmpty.passwordPlan, { plain: SAMPLE.def, mustChange: true });
  const own = userFromSupabase({ id: 'o', nik: 'MBI26-062', name: 'O', warehouse: 'MBI', role: 'coordinator', password: SAMPLE.own, custom_password: SAMPLE.vaultOther, raw_data: {} }, opts);
  assert.deepEqual(own.passwordPlan, { plain: SAMPLE.own, mustChange: false });
  const adm = userFromSupabase({ id: 'mbi-admin', nik: 'ADM001', name: 'Admin', warehouse: 'MBI', role: 'admin', password: SAMPLE.admMbi, custom_password: SAMPLE.vault, raw_data: {} }, opts);
  assert.deepEqual(adm.passwordPlan, { plain: SAMPLE.vault, mustChange: false });
  const admDefault = userFromSupabase({ id: 'mai-admin', nik: 'ADM-MAI', name: 'Admin', warehouse: 'MAI', role: 'admin', password: SAMPLE.admMai, raw_data: {} }, opts);
  assert.deepEqual(admDefault.passwordPlan, { plain: SAMPLE.admMai, mustChange: true });
  const scanner = userFromSupabase({ id: 'sc', nik: 'ABSEN-MBI', name: 'Scanner', warehouse: 'MBI', role: 'scanner', password: SAMPLE.def, raw_data: {} }, opts);
  assert.equal(scanner.passwordPlan.plain, null);
  const staff = userFromSupabase({ id: 'st', nik: 'MBI26-050', name: 'St', warehouse: 'MBI', role: 'staff', password: SAMPLE.none, raw_data: { isActive: false } }, opts);
  assert.equal(staff.passwordPlan.plain, null);
  assert.equal(staff.row.status, 'inactive');
});
