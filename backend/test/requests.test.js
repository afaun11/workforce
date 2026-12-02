// Tes pengajuan Sakit/Cuti & Lembur (tahap 5). Database TERPISAH "wfm_test"; dilewati bila PostgreSQL dev tidak menyala.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import knex from 'knex';
import bcrypt from 'bcryptjs';

const TEST_DB = 'wfm_test';
process.env.PG_DATABASE = TEST_DB;
process.env.EMPLOYEE_INITIAL_PASSWORD = 'AwalUji-2026';
const PW = 'ContohSandi1'; // kata sandi CONTOH untuk semua akun uji

let skip = false;
let db;
let closeDb;
let server;
let base;
let calculateOvertime;

const h = bcrypt.hashSync(PW, 4);
const USERS = () => [
  { id: 'mbi-admin', nik: 'ADM001', name: 'Admin Gudang MBI', warehouse: 'MBI', role: 'admin', password_hash: h },
  { id: 'mbi-scanner', nik: 'ABSEN-MBI', name: 'Scanner Presensi Gudang', warehouse: 'MBI', role: 'scanner' },
  { id: 'coord', nik: 'MBI26-006', name: 'IHSAN', warehouse: 'MBI', role: 'coordinator', dept: 'Coordinator', password_hash: h },
  { id: 'spv', nik: 'MBI26-121', name: 'SALEH', warehouse: 'MBI', role: 'supervisor', dept: 'Supervisor', password_hash: h },
  { id: 'mgr', nik: 'MGR001', name: 'BAPAK MANAGER', warehouse: 'MBI', role: 'manager', dept: 'Manager', password_hash: h },
  { id: 'u1', nik: 'MBI26-001', name: 'UMAR AZIZ', warehouse: 'MBI', role: 'staff', dept: 'Warehouse Staff', outsource: 'Staffinc', phone: '0812' },
  { id: 'u2', nik: 'MBI26-002', name: 'RIZKI ELIYANSYAH', warehouse: 'MBI', role: 'staff', dept: 'Warehouse Staff', outsource: 'ADP' },
  { id: 'u3', nik: 'MBI26-003', name: 'NONAKTIF', warehouse: 'MBI', role: 'staff', status: 'inactive' },
  { id: 'mai1', nik: 'MAI26-001', name: 'SITI MAI', warehouse: 'MAI', role: 'staff' },
];

before(async () => {
  const { env } = await import('../src/config.js');
  const conn = { host: env('PG_HOST', '127.0.0.1'), port: Number(env('PG_PORT', '5432')), user: env('PG_USER'), password: env('PG_PASSWORD') };
  const admin = knex({ client: 'pg', connection: { ...conn, database: 'postgres', connectionTimeoutMillis: 3000 } });
  try {
    const exists = await admin.raw('SELECT 1 FROM pg_database WHERE datname = ?', [TEST_DB]);
    if (!exists.rows.length) await admin.raw('CREATE DATABASE ??', [TEST_DB]);
  } catch {
    skip = true;
  } finally {
    await admin.destroy();
  }
  if (skip) return;
  const setup = knex({ client: 'pg', connection: { ...conn, database: TEST_DB } });
  const dir = path.resolve(import.meta.dirname, '../../database/postgres');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await setup.raw(fs.readFileSync(path.join(dir, f), 'utf8'));
  await setup.destroy();
  const cfg = await import('../src/config.js');
  db = cfg.getDb();
  closeDb = cfg.closeDb;
  ({ calculateOvertime } = await import('../src/requests.js'));
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  if (skip) return;
  await db.raw('TRUNCATE sessions, attendance, leaves, overtime, users');
  await db('users').insert(USERS());
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (closeDb) await closeDb();
});

const call = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const tokens = {};
const as = async (nik) => {
  tokens[nik] = (await call('POST', '/api/auth/login', { warehouse: 'MBI', identifier: nik, password: PW })).body.token;
  return tokens[nik];
};
const LEAVE = { nik: 'MBI26-001', type: 'sakit', startDate: '2026-11-16', endDate: '2026-11-17', reason: 'Demam' };

test('calculateOvertimeNominal: aturan upah lama (Hari Kerja potong istirahat >= 5 jam, Hari Libur flat)', (t) => {
  if (skip) return t.skip('PostgreSQL dev tidak menyala');
  const c = (d, s, e) => { const r = calculateOvertime(d, s, e); return [r.totalHours, r.effectiveHours, r.nominal]; };
  assert.deepEqual(c('hari_kerja', '17:00', '22:00'), [5, 4, 125000]);
  assert.deepEqual(c('hari_kerja', '13:00', '17:00'), [4, 4, 125000]);
  assert.deepEqual(c('hari_kerja', '17:00', '20:00'), [3, 3, 93750]);
  assert.deepEqual(c('hari_kerja', '22:00', '03:00'), [5, 4, 125000]); // lewat tengah malam
  assert.deepEqual(c('hari_kerja', '17:00', '23:30'), [6.5, 5.5, 171875]);
  assert.deepEqual(c('hari_libur', '08:00', '12:00'), [4, 4, 120000]);
});

test('cuti: coordinator mengajukan -> SPV tahap 1 -> Manager final (nama penyetuju dari sesi)', async (t) => {
  if (skip) return t.skip();
  const coord = await as('MBI26-006');
  const list0 = await call('GET', '/api/leaves', undefined, coord);
  assert.equal(list0.status, 200);
  assert.equal(list0.body.canSubmit, true);
  assert.deepEqual(list0.body.employees.map((e) => e.nik), ['MBI26-001', 'MBI26-002', 'MBI26-006', 'MBI26-121']); // tanpa akun sistem (admin/manager/scanner) ['MBI26-001', 'MBI26-002']); // tanpa akun sistem & nonaktif nonaktif
  assert.equal(list0.body.employees[0].phone, undefined); // field minimum saja

  const add = await call('POST', '/api/leaves', { ...LEAVE, approved_by: 'PALSU' }, coord);
  assert.equal(add.status, 200);
  const row0 = await db('leaves').where({ id: add.body.id }).first();
  assert.equal(row0.status, 'pending');
  assert.equal(row0.user_name, 'UMAR AZIZ');
  assert.equal(row0.approved_by, null);

  assert.equal((await call('POST', `/api/leaves/${add.body.id}/decision`, { action: 'approved' }, coord)).status, 403);

  const spv = await as('MBI26-121');
  const s1 = await call('POST', `/api/leaves/${add.body.id}/decision`, { action: 'approve_spv' }, spv);
  assert.equal(s1.status, 200);
  assert.equal(s1.body.status, 'pending_manager');
  assert.match(s1.body.message, /disetujui tahap 1 oleh SALEH/);
  const again = await call('POST', `/api/leaves/${add.body.id}/decision`, { action: 'approve_spv' }, spv);
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'Pengajuan ini sudah diproses dan tidak berstatus Menunggu SPV.');
  assert.equal((await call('POST', `/api/leaves/${add.body.id}/decision`, { action: 'rejected' }, spv)).status, 409); // SPV hanya tolak "Menunggu SPV"

  const mgr = await as('MGR001');
  const f = await call('POST', `/api/leaves/${add.body.id}/decision`, { action: 'approved' }, mgr);
  assert.equal(f.status, 200);
  const row = await db('leaves').where({ id: add.body.id }).first();
  assert.equal(row.status, 'approved');
  assert.equal(row.spv_approved_by, 'SALEH (SUPERVISOR)');
  assert.equal(row.mgr_approved_by, 'BAPAK MANAGER (MANAGER)');
  assert.equal(row.approved_by, 'SALEH (SUPERVISOR) & BAPAK MANAGER');
  assert.equal((await call('POST', `/api/leaves/${add.body.id}/decision`, { action: 'approved' }, mgr)).body.error, 'Pengajuan ini sudah selesai diproses.');
});

test('cuti: Manager "Setujui Langsung", SPV menolak, validasi input, scanner ditolak, isolasi gudang', async (t) => {
  if (skip) return t.skip();
  const coord = await as('MBI26-006');
  const a = (await call('POST', '/api/leaves', LEAVE, coord)).body.id;
  const b = (await call('POST', '/api/leaves', { ...LEAVE, type: 'cuti' }, coord)).body.id;
  const mgr = await as('MGR001');
  await call('POST', `/api/leaves/${a}/decision`, { action: 'approved' }, mgr);
  const ra = await db('leaves').where({ id: a }).first();
  assert.equal(ra.spv_approved_by, 'Disetujui Langsung (MANAGER)');
  assert.equal(ra.approved_by, 'Disetujui Langsung (MANAGER) & BAPAK MANAGER');

  const spv = await as('MBI26-121');
  const rj = await call('POST', `/api/leaves/${b}/decision`, { action: 'rejected' }, spv);
  assert.equal(rj.body.message, 'Pengajuan berhasil DITOLAK oleh SALEH.');
  assert.equal((await db('leaves').where({ id: b }).first()).rejected_by, 'SALEH (SUPERVISOR)');

  assert.equal((await call('POST', '/api/leaves', { ...LEAVE, endDate: '2026-11-15' }, coord)).status, 400);
  assert.equal((await call('POST', '/api/leaves', { ...LEAVE, type: 'izin' }, coord)).status, 400);
  assert.equal((await call('POST', '/api/leaves', { ...LEAVE, startDate: '2026-02-30' }, coord)).status, 400);
  assert.equal((await call('POST', '/api/leaves', { ...LEAVE, nik: 'MAI26-001' }, coord)).status, 400); // karyawan gudang lain
  assert.equal((await call('POST', '/api/leaves', { ...LEAVE, nik: 'MBI26-003' }, coord)).status, 400); // nonaktif

  const scan = (await call('POST', '/api/auth/scanner-login', { warehouse: 'MBI' })).body.token;
  assert.equal((await call('GET', '/api/leaves', undefined, scan)).status, 403);

  await db('leaves').insert({ id: 'lv-mai-x', warehouse: 'MAI', user_nik: 'MAI26-001', type: 'sakit', start_date: '2026-11-16', end_date: '2026-11-16' });
  assert.equal((await call('POST', '/api/leaves/lv-mai-x/decision', { action: 'approved' }, mgr)).status, 404);
  assert.ok(!(await call('GET', '/api/leaves', undefined, mgr)).body.leaves.some((l) => l.id === 'lv-mai-x'));
});

test('lembur: input massal hitung upah di server, alur persetujuan, admin punya izin approve (seperti legacy)', async (t) => {
  if (skip) return t.skip();
  const coord = await as('MBI26-006');
  const body = { date: '2026-11-14', dayType: 'hari_kerja', startTime: '17:00', endTime: '22:00', reason: 'Stok Opname', niks: ['MBI26-001', 'mbi26-002', 'MBI26-003', 'TIDAKADA'], nominal: 9999999 };
  const r = await call('POST', '/api/overtime', body, coord);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.count, r.body.nominal, r.body.total], [2, 125000, 250000]); // nonaktif & tak dikenal dilewati
  assert.equal((await call('POST', '/api/overtime', { ...body, niks: [] }, coord)).status, 400);
  assert.equal((await call('POST', '/api/overtime', { ...body, startTime: '25:00' }, coord)).status, 400);

  const list = await call('GET', '/api/overtime', undefined, coord);
  assert.equal(list.body.overtime.length, 2);
  const ot = list.body.overtime.find((o) => o.userNik === 'MBI26-002');
  assert.deepEqual([ot.totalHours, ot.effectiveHours, ot.nominal, ot.outsource, ot.dept], [5, 4, 125000, 'ADP', 'Warehouse Staff']);

  const spv = await as('MBI26-121');
  const s1 = await call('POST', `/api/overtime/${ot.id}/decision`, { action: 'approve_spv' }, spv);
  assert.match(s1.body.message, /Pengajuan lembur RIZKI ELIYANSYAH \(2026-11-14\) berhasil disetujui tahap 1 oleh SALEH/);
  const admin = await as('ADM001');
  const f = await call('POST', `/api/overtime/${ot.id}/decision`, { action: 'approved' }, admin);
  assert.equal(f.status, 200);
  assert.match(f.body.message, /Data lembur terkunci permanen/);
  assert.equal((await db('overtime').where({ id: ot.id }).first()).approved_by, 'SALEH (SUPERVISOR) & Admin Gudang MBI');
});

test('dashboard: angka ringkas gudang aktif (karyawan reguler, cuti aktif hari ini, antrean per jenis/status)', async (t) => {
  if (skip) return t.skip();
  const coord = await as('MBI26-006');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  await db('leaves').insert([
    { id: 'a', warehouse: 'MBI', user_nik: 'MBI26-001', type: 'cuti', start_date: today, end_date: today, status: 'approved' },
    { id: 'b', warehouse: 'MBI', user_nik: 'MBI26-001', type: 'cuti', start_date: today, end_date: today, status: 'pending_manager' },
    { id: 'c', warehouse: 'MBI', user_nik: 'MBI26-002', type: 'sakit', start_date: today, end_date: today, status: 'pending' },
    { id: 'd', warehouse: 'MAI', user_nik: 'MAI26-001', type: 'sakit', start_date: today, end_date: today, status: 'pending' },
  ]);
  const r = await call('GET', '/api/dashboard', undefined, coord);
  assert.equal(r.status, 200);
  assert.equal(r.body.totalEmployees, 5); // tanpa admin/manager/scanner, termasuk nonaktif (seperti legacy)
  assert.equal(r.body.todayLeaves, 1);
  assert.deepEqual(r.body.pending.cuti, { pending: 0, pending_manager: 1 });
  assert.deepEqual(r.body.pending.sakit, { pending: 1, pending_manager: 0 });
  const scan = (await call('POST', '/api/auth/scanner-login', { warehouse: 'MBI' })).body.token;
  assert.equal((await call('GET', '/api/dashboard', undefined, scan)).status, 403);
});

test('record absen: filter tanggal, absen manual (1 baris/hari), koreksi lintas hari, hapus, hak akses', async (t) => {
  if (skip) return t.skip();
  const admin = await as('ADM001');
  const coord = await as('MBI26-006');
  await db('attendance').insert([
    { id: 'r1', warehouse: 'MBI', user_nik: 'MBI26-001', user_name: 'UMAR AZIZ', date: '2026-11-10', check_in_time: '2026-11-10T01:00:00Z', check_out_time: '2026-11-10T10:00:00Z' },
    { id: 'r2', warehouse: 'MBI', user_nik: 'MBI26-002', user_name: 'RIZKI', date: '2026-11-12', check_in_time: '2026-11-12T01:05:00Z' },
    { id: 'm1', warehouse: 'MAI', user_nik: 'MAI26-001', user_name: 'SITI', date: '2026-11-12', check_in_time: '2026-11-12T01:00:00Z' },
  ]);
  const list = await call('GET', '/api/reports/attendance?start=2026-11-12&end=2026-11-11', undefined, admin); // terbalik -> ditukar
  assert.equal(list.status, 200);
  assert.deepEqual([list.body.start, list.body.end], ['2026-11-11', '2026-11-12']);
  assert.deepEqual(list.body.records.map((r) => r.id), ['r2']);
  assert.equal((await call('GET', '/api/reports/attendance', undefined, admin)).body.records.length, 2); // gudang lain tidak ikut

  const form = { warehouse: 'MBI', nik: 'mbi26-001', date: '2026-11-13', inTime: '20:00', outTime: '05:00:00', crossDay: 'yes', inStatus: 'on_time', notes: '' };
  assert.equal((await call('POST', '/api/attendance/manual', form, coord)).status, 403); // coordinator: bukan Admin/Manager
  assert.equal((await call('POST', '/api/attendance/manual', { ...form, crossDay: 'no' }, admin)).status, 400); // pulang sebelum masuk
  const add = await call('POST', '/api/attendance/manual', form, admin);
  assert.equal(add.status, 200);
  const row = await db('attendance').where({ id: add.body.id }).first();
  assert.equal(row.user_nik, 'MBI26-001');
  assert.equal(row.notes, 'Input Manual Admin');
  assert.equal(new Date(row.check_out_time).toISOString(), '2026-11-13T22:00:00.000Z'); // 05:00 WIB esok hari
  assert.equal((await call('POST', '/api/attendance/manual', form, admin)).status, 409); // hari yang sama sudah ada
  assert.equal((await call('POST', '/api/attendance/manual', { ...form, warehouse: 'MAI', nik: 'MAI26-001' }, admin)).status, 403); // admin terkunci gudangnya

  const ed = await call('PUT', '/api/attendance/r2', { date: '2026-11-12', inTime: '08:00:00', outTime: '17:00:00', inStatus: 'late', crossDay: 'no', notes: '' }, admin);
  assert.equal(ed.status, 200);
  const r2 = await db('attendance').where({ id: 'r2' }).first();
  assert.deepEqual([r2.check_in_status, r2.notes, r2.corrected_by_admin], ['late', 'Koreksi Admin', true]);
  assert.equal((await call('PUT', `/api/attendance/${add.body.id}`, { date: '2026-11-10', inTime: '08:00' }, admin)).status, 409); // MBI26-001 sudah punya record tgl 10
  assert.equal((await call('PUT', '/api/attendance/m1', { date: '2026-11-12', inTime: '08:00' }, admin)).status, 404); // gudang lain

  assert.equal((await call('POST', '/api/attendance/delete', { ids: ['r1'] }, coord)).status, 403);
  const del = await call('POST', '/api/attendance/delete', { ids: ['r1', 'm1'] }, admin);
  assert.equal(del.body.deleted, 1); // m1 (MAI) tidak tersentuh
  assert.ok(await db('attendance').where({ id: 'm1' }).first());
});

test('laporan: izin per tab, data matriks (rentang & cuti beririsan), hapus rekap hanya gudang sendiri', async (t) => {
  if (skip) return t.skip();
  const admin = await as('ADM001');
  await db('users').where({ id: 'coord' }).update({ permissions: JSON.stringify({ perm_rep_workhours: false, perm_rep_leaves: false, perm_rep_reset_att: false }) });
  const coord = await as('MBI26-006'); // izin eksplisit mematikan tab Jam Kerja & Rekap Pengajuan
  await db('leaves').insert([
    { id: 'l1', warehouse: 'MBI', user_nik: 'MBI26-001', type: 'sakit', start_date: '2026-10-30', end_date: '2026-11-02', status: 'approved' },
    { id: 'l2', warehouse: 'MBI', user_nik: 'MBI26-002', type: 'cuti', start_date: '2026-11-05', end_date: '2026-11-05', status: 'pending' },
    { id: 'l3', warehouse: 'MAI', user_nik: 'MAI26-001', type: 'sakit', start_date: '2026-11-05', end_date: '2026-11-05', status: 'approved' },
  ]);
  await db('attendance').insert({ id: 'a1', warehouse: 'MBI', user_nik: 'MBI26-002', user_name: 'RIZKI', date: '2026-11-03', check_in_time: '2026-11-03T01:00:00Z' });
  const mx = await call('GET', '/api/reports/matrix?start=2026-11-30&end=2026-11-01', undefined, coord);
  assert.equal(mx.status, 200);
  assert.deepEqual([mx.body.start, mx.body.end], ['2026-11-01', '2026-11-30']);
  assert.deepEqual(mx.body.leaves.map((l) => l.id), ['l1']); // hanya disetujui & beririsan, gudang sendiri
  assert.deepEqual(mx.body.attendance.map((a) => a.id), ['a1']);
  assert.equal((await call('GET', '/api/reports/matrix?start=2026-01-01', undefined, coord)).status, 400);
  assert.equal((await call('GET', '/api/reports/workhours', undefined, coord)).status, 403);
  assert.equal((await call('GET', '/api/reports/leaves', undefined, coord)).status, 403);
  const lv = await call('GET', '/api/reports/leaves', undefined, admin);
  assert.deepEqual(lv.body.leaves.map((l) => l.id).sort(), ['l1', 'l2']);
  assert.equal((await call('POST', '/api/reports/leaves/delete', { ids: ['l2'] }, coord)).status, 403);
  const del = await call('POST', '/api/reports/leaves/delete', { ids: ['l2', 'l3'] }, admin);
  assert.equal(del.body.deleted, 1);
  assert.ok(await db('leaves').where({ id: 'l3' }).first());
});

test('pengaturan: profil sendiri (nama ikut di riwayat), tema hanya Admin/Manager, suara kustom', async (t) => {
  if (skip) return t.skip();
  const spv = await as('MBI26-121');
  await db('leaves').insert({ id: 'p1', warehouse: 'MBI', user_nik: 'MBI26-121', user_name: 'SALEH', type: 'cuti', start_date: '2026-11-01', end_date: '2026-11-01' });
  assert.equal((await call('PUT', '/api/account/profile', { name: '', phone: '', email: '' }, spv)).status, 400);
  assert.equal((await call('PUT', '/api/account/profile', { name: 'SALEH B', phone: '0812', email: 'bukan-email' }, spv)).status, 400);
  const pr = await call('PUT', '/api/account/profile', { name: 'SALEH B', phone: '0812-1', email: ['saleh', 'contoh.id'].join('@'), role: 'admin' }, spv);
  assert.equal(pr.status, 200);
  const me = await db('users').where({ id: 'spv' }).first();
  assert.deepEqual([me.name, me.phone, me.role], ['SALEH B', '0812-1', 'supervisor']); // role dari client diabaikan
  assert.equal((await db('leaves').where({ id: 'p1' }).first()).user_name, 'SALEH B');

  assert.equal((await call('PUT', '/api/ui-settings', { theme: 'emerald' }, spv)).status, 403);
  const admin = await as('ADM001');
  assert.equal((await call('PUT', '/api/ui-settings', { theme: 'ungu' }, admin)).status, 400);
  assert.equal((await call('PUT', '/api/ui-settings', { theme: 'emerald' }, admin)).body.theme, 'emerald');
  assert.equal((await call('GET', '/api/ui-settings')).body.theme, 'emerald');

  const wav = `data:audio/wav;base64,${Buffer.from('RIFF....WAVEfmt ').toString('base64')}`;
  assert.equal((await call('PUT', '/api/sound-settings/success', { name: 'x.wav', dataUrl: wav }, spv)).status, 403); // spv tanpa izin suara
  assert.equal((await call('PUT', '/api/sound-settings/success', { name: 'x.html', dataUrl: 'data:text/html;base64,PGI+' }, admin)).status, 400);
  assert.equal((await call('PUT', '/api/sound-settings/success', { name: 'besar.wav', dataUrl: `data:audio/wav;base64,${Buffer.alloc(2 * 1024 * 1024 + 10).toString('base64')}` }, admin)).status, 400);
  assert.equal((await call('PUT', '/api/sound-settings/success', { name: 'nada.wav', dataUrl: wav }, admin)).status, 200);
  const scan = (await call('POST', '/api/auth/scanner-login', { warehouse: 'MBI' })).body.token;
  const snd = await call('GET', '/api/sound-settings', undefined, scan);
  assert.equal(snd.body.sounds.success.name, 'nada.wav');
  assert.equal(snd.body.sounds.error, null);
  await call('DELETE', '/api/sound-settings/success', undefined, admin);
  assert.equal((await call('GET', '/api/sound-settings', undefined, scan)).body.sounds.success, null);
});

test('hak akses: cakupan gudang, cegah eskalasi oleh non-Admin, multi-gudang, akun baru wajib ganti password', async (t) => {
  if (skip) return t.skip();
  const admin = await as('ADM001');
  const list = await call('GET', '/api/permissions/accounts', undefined, admin);
  assert.equal(list.status, 200);
  const niks = list.body.accounts.map((a) => a.nik);
  assert.ok(niks.includes('MBI26-001') && !niks.includes('ABSEN-MBI') && !niks.includes('MAI26-001')); // admin terkunci MBI, tanpa scanner
  assert.equal(niks[0], 'ADM001');
  assert.equal(list.body.definitions.length > 0, true);
  const u1 = list.body.accounts.find((a) => a.nik === 'MBI26-001');
  assert.equal(u1.presets.supervisor.perm_approve_leave_spv, true);

  const perms = { ...u1.values, perm_rep_records: true, perm_wh_switch: true };
  assert.equal((await call('PUT', '/api/permissions/u1', { permissions: perms }, admin)).status, 403); // admin 1 gudang: tak bisa beri multi-gudang
  const ok = await call('PUT', '/api/permissions/u1', { permissions: { ...perms, perm_wh_switch: false } }, admin);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.newAccount, true);
  const row = await db('users').where({ id: 'u1' }).first();
  assert.deepEqual([row.has_account, row.must_change_password, row.permissions.perm_rep_records, row.permissions.perm_wh_mai], [true, true, true, false]);
  assert.equal((await call('PUT', '/api/permissions/u1', { permissions: { perm_rep_records: true } }, admin)).status, 400); // harus lengkap
  assert.equal((await call('PUT', '/api/permissions/mai1', { permissions: perms }, admin)).status, 404); // gudang lain

  const spv = await as('MBI26-121'); // supervisor: punya perm_sys_manage_permissions bawaan
  const spvList = (await call('GET', '/api/permissions/accounts', undefined, spv)).body.accounts;
  const u2 = spvList.find((a) => a.nik === 'MBI26-002');
  assert.equal((await call('PUT', '/api/permissions/u2', { permissions: { ...u2.values, perm_rep_reset_att: true } }, spv)).status, 403); // spv tak punya izin hapus
  assert.equal((await call('PUT', '/api/permissions/mbi-admin', { permissions: u2.values }, spv)).status, 403);
  assert.equal((await call('PUT', '/api/permissions/u2', { permissions: { ...u2.values, perm_rep_matrix: true } }, spv)).status, 200);
  const coord = await as('MBI26-006');
  assert.equal((await call('GET', '/api/permissions/accounts', undefined, coord)).status, 403);
});
