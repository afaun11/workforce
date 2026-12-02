// Tes master karyawan & GPS (tahap 4). Database TERPISAH "wfm_test"; dilewati bila PostgreSQL dev tidak menyala.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import knex from 'knex';
import bcrypt from 'bcryptjs';

const TEST_DB = 'wfm_test';
process.env.PG_DATABASE = TEST_DB;
process.env.EMPLOYEE_INITIAL_PASSWORD = 'AwalUji-2026';
const SAMPLE = { admin: 'RahasiaAdmin1', coord: 'PunyaSendiri9' }; // kata sandi CONTOH

let skip = false;
let db;
let closeDb;
let server;
let base;
let nextNik;

const USERS = () => [
  { id: 'mbi-admin', nik: 'ADM001', name: 'Admin Gudang MBI', warehouse: 'MBI', role: 'admin', password_hash: bcrypt.hashSync(SAMPLE.admin, 4) },
  { id: 'mbi-scanner', nik: 'ABSEN-MBI', name: 'Scanner Presensi Gudang', warehouse: 'MBI', role: 'scanner' },
  { id: 'coord', nik: 'MBI26-006', name: 'IHSAN', warehouse: 'MBI', role: 'coordinator', dept: 'Coordinator', password_hash: bcrypt.hashSync(SAMPLE.coord, 4) },
  { id: 'u1', nik: 'MBI26-001', name: 'UMAR AZIZ', warehouse: 'MBI', role: 'staff', dept: 'Warehouse Staff', outsource: 'Staffinc', join_date: '2025-01-01' },
  { id: 'u2', nik: 'MBI26-002', name: 'RIZKI ELIYANSYAH', warehouse: 'MBI', role: 'staff', dept: 'Warehouse Staff', outsource: 'Staffinc' },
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
  ({ nextNik } = await import('../src/employees.js'));
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  if (skip) return;
  await db.raw('TRUNCATE sessions, attendance, leaves, overtime, users');
  await db('users').insert(USERS());
  await db('warehouses').where({ code: 'MBI' }).update({ lat: -6.263295, lng: 106.877066, radius_m: 30 });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (closeDb) await closeDb();
});

const call = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const loginAs = async (identifier, secret) => (await call('POST', '/api/auth/login', { warehouse: 'MBI', identifier, password: secret })).body.token;
const NEW = { name: 'BUDI BARU', role: 'staff', dept: 'warehouse staff', outsource: 'adp', phone: '0812345678', email: '', joinDate: '2026-11-01' };

test('nextNik: lanjut dari nomor terbesar, format <GUDANG><YY>-<3 digit>', (t) => {
  if (skip) return t.skip('PostgreSQL dev tidak menyala');
  const now = new Date('2026-05-01');
  assert.equal(nextNik(['MBI26-001', 'MBI26-009', 'ADM001'], 'MBI', now), 'MBI26-010');
  assert.equal(nextNik([], 'MAI', now), 'MAI26-001');
});

test('daftar karyawan: tanpa akun sistem, urut NIK, hanya gudang aktif', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const r = await call('GET', '/api/employees', undefined, token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.employees.map((e) => e.nik), ['MBI26-001', 'MBI26-002', 'MBI26-006']);
  assert.equal(r.body.employees[0].password_hash, undefined);
  assert.equal((await call('GET', '/api/employees?warehouse=MAI', undefined, token)).status, 403); // admin dikunci ke gudangnya
});

test('tambah karyawan: NIK otomatis, staff tanpa akun; coordinator dapat akun wajib-ganti-password', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const a = await call('POST', '/api/employees', NEW, token);
  assert.equal(a.status, 200);
  assert.match(a.body.employee.nik, /^MBI\d{2}-\d{3}$/);
  assert.equal(a.body.employee.outsource, 'ADP');
  assert.equal(a.body.hasAccount, false);
  const c = await call('POST', '/api/employees', { ...NEW, name: 'KOOR BARU', role: 'coordinator', nik: 'MBI26-200' }, token);
  assert.equal(c.body.employee.nik, 'MBI26-200');
  assert.equal(c.body.employee.dept, 'Coordinator');
  const row = await db('users').where({ nik: 'MBI26-200' }).first();
  assert.equal(row.must_change_password, true);
  assert.equal(row.permissions.perm_submit_batch_ot, true);
  const dup = await call('POST', '/api/employees', { ...NEW, nik: 'mbi26-001' }, token);
  assert.equal(dup.status, 400);
  assert.match(dup.body.error, /sudah digunakan oleh karyawan: UMAR AZIZ/);
  assert.equal((await call('POST', '/api/employees', { ...NEW, phone: '' }, token)).status, 400);
});

test('edit: ganti NIK/nama memperbarui riwayat presensi, cuti & lembur; posisi Admin hanya oleh Admin', async (t) => {
  if (skip) return t.skip();
  await db('attendance').insert({ id: 'a1', warehouse: 'MBI', user_id: 'u1', user_nik: 'MBI26-001', user_name: 'UMAR AZIZ', date: '2026-11-10', check_in_time: '2026-11-10T01:00:00Z' });
  await db('leaves').insert({ id: 'l1', warehouse: 'MBI', user_nik: 'MBI26-001', user_name: 'UMAR AZIZ', type: 'sakit', start_date: '2026-11-11', end_date: '2026-11-11' });
  await db('overtime').insert({ id: 'o1', warehouse: 'MBI', user_id: 'u1', user_nik: 'MBI26-001', user_name: 'UMAR AZIZ', date: '2026-11-12' });
  const token = await loginAs('ADM001', SAMPLE.admin);
  const r = await call('PUT', '/api/employees/u1', { ...NEW, name: 'UMAR AZIZ W', nik: 'MBI26-101', role: 'staff' }, token);
  assert.equal(r.status, 200);
  assert.equal((await db('attendance').where({ id: 'a1' }).first()).user_nik, 'MBI26-101');
  assert.equal((await db('leaves').where({ id: 'l1' }).first()).user_name, 'UMAR AZIZ W');
  assert.equal((await db('overtime').where({ id: 'o1' }).first()).user_nik, 'MBI26-101');
  const coordToken = await loginAs('MBI26-006', SAMPLE.coord);
  await db('users').where({ id: 'coord' }).update({ permissions: JSON.stringify({ perm_emp_edit: true }) });
  const esc = await call('PUT', '/api/employees/u2', { ...NEW, nik: 'MBI26-002', role: 'admin' }, coordToken);
  assert.equal(esc.status, 403);
  assert.equal((await call('PUT', '/api/employees/mbi-admin', { ...NEW, nik: 'ADM001' }, token)).status, 404); // akun sistem terlindungi
});

test('status & hapus: akun sistem tidak tersentuh; nonaktif mengakhiri sesi', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const s = await call('POST', '/api/employees/status', { ids: ['u1', 'mbi-admin'], status: 'inactive' }, token);
  assert.equal(s.body.changed, 1);
  assert.equal((await db('users').where({ id: 'mbi-admin' }).first()).status, 'active');
  assert.equal((await call('POST', '/api/employees/delete', { ids: ['mbi-scanner'] }, token)).status, 404);
  const d = await call('POST', '/api/employees/delete', { ids: ['u2', 'mai1'] }, token);
  assert.equal(d.body.deleted, 1); // karyawan MAI di luar gudang admin MBI
  assert.equal(await db('users').where({ id: 'mai1' }).first().then(Boolean), true);
});

test('reset semua: hanya karyawan biasa gudang aktif yang dihapus', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const r = await call('POST', '/api/employees/reset-all', {}, token);
  assert.equal(r.body.deleted, 3);
  assert.deepEqual((await db('users').orderBy('id')).map((u) => u.id), ['mai1', 'mbi-admin', 'mbi-scanner']);
});

test('impor Excel: gabung (cocok nama -> diperbarui, baru ditambah) & ganti total (yang tidak ada dihapus)', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const merge = await call('POST', '/api/employees/import', { mode: 'merge', rows: [
    { name: 'RIZKI ELIYANSYAH', nik: 'MBI26-002', dept: 'Warehouse Staff', outsource: 'ADP', phone: '0811' },
    { name: 'ORANG BARU', nik: '15', dept: 'Coordinator', outsource: 'Internal', phone: '0822', joinDate: '2026-01-02' },
  ] }, token);
  assert.equal(merge.status, 200);
  assert.deepEqual([merge.body.updated, merge.body.added, merge.body.removed], [1, 1, 0]);
  const baru = await db('users').where({ name: 'ORANG BARU' }).first();
  assert.match(baru.nik, /^MBI\d{2}-015$/);
  assert.equal(baru.role, 'coordinator');
  assert.equal(baru.must_change_password, true);
  assert.equal((await db('users').where({ id: 'u2' }).first()).outsource, 'ADP');

  const replace = await call('POST', '/api/employees/import', { mode: 'replace', rows: [{ name: 'UMAR AZIZ', nik: 'MBI26-001', phone: '0833' }] }, token);
  assert.deepEqual([replace.body.updated, replace.body.added, replace.body.removed], [1, 0, 3]);
  assert.deepEqual((await db('users').where({ warehouse: 'MBI' }).orderBy('id')).map((u) => u.id), ['mbi-admin', 'mbi-scanner', 'u1']);

  const clash = await call('POST', '/api/employees/import', { mode: 'merge', rows: [{ name: 'LAIN', nik: 'MBI26-001' }] }, token);
  assert.equal(clash.status, 400);
});

test('izin: coordinator bawaan boleh lihat, tidak boleh tambah/hapus/impor; scanner ditolak', async (t) => {
  if (skip) return t.skip();
  const coord = await loginAs('MBI26-006', SAMPLE.coord);
  assert.equal((await call('GET', '/api/employees', undefined, coord)).status, 200);
  assert.equal((await call('POST', '/api/employees', NEW, coord)).status, 403);
  assert.equal((await call('POST', '/api/employees/delete', { ids: ['u1'] }, coord)).status, 403);
  assert.equal((await call('POST', '/api/employees/import', { mode: 'merge', rows: [{ name: 'X' }] }, coord)).status, 403);
  const sc = (await call('POST', '/api/auth/scanner-login', { warehouse: 'MBI' })).body.token;
  assert.equal((await call('GET', '/api/employees', undefined, sc)).status, 403);
});

test('radius GPS: 10–1000 m, titik tidak berubah saat ganti radius, coordinator bawaan ditolak', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const r = await call('PUT', '/api/warehouses/current/radius', { radius: 100 }, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.warehouse.radius, 100);
  assert.equal(r.body.warehouse.lat, -6.263295);
  assert.equal((await call('PUT', '/api/warehouses/current/radius', { radius: 37 }, token)).body.warehouse.radius, 37);
  for (const bad of [5, 1001, 30.5, 'abc', null]) {
    assert.equal((await call('PUT', '/api/warehouses/current/radius', { radius: bad }, token)).status, 400, String(bad));
  }
  const coord = await loginAs('MBI26-006', SAMPLE.coord);
  assert.equal((await call('PUT', '/api/warehouses/current/radius', { radius: 50 }, coord)).status, 403);
});

test('titik GPS dari peta: simpan lat/lng + radius, validasi wilayah Indonesia, hanya pemegang izin GPS', async (t) => {
  if (skip) return t.skip();
  const token = await loginAs('ADM001', SAMPLE.admin);
  const ok = await call('PUT', '/api/warehouses/current/location', { lat: -6.2641234567, lng: '106.8765432', radius: 45 }, token);
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.warehouse.lat, ok.body.warehouse.lng, ok.body.warehouse.radius], [-6.2641235, 106.8765432, 45]);
  const row = await db('warehouses').where({ code: 'MBI' }).first();
  assert.deepEqual([row.lat, row.lng, row.radius_m], [-6.2641235, 106.8765432, 45]);
  const bad = [
    { lat: 106.87, lng: -6.26, radius: 30 }, // tertukar
    { lat: 48.85, lng: 2.35, radius: 30 }, // luar Indonesia
    { lat: 'x', lng: 106.8, radius: 30 },
    { lat: -6.26, lng: 106.8, radius: 2000 },
    { lng: 106.8, radius: 30 },
  ];
  for (const b of bad) assert.equal((await call('PUT', '/api/warehouses/current/location', b, token)).status, 400, JSON.stringify(b));
  const after = await db('warehouses').where({ code: 'MBI' }).first();
  assert.equal(after.lat, -6.2641235); // tidak berubah oleh permintaan yang ditolak
  const coord = await loginAs('MBI26-006', SAMPLE.coord);
  assert.equal((await call('PUT', '/api/warehouses/current/location', { lat: -6.2, lng: 106.8, radius: 30 }, coord)).status, 403);
  assert.equal((await call('PUT', '/api/warehouses/current/location', { lat: -6.2, lng: 106.8, radius: 30 })).status, 401);
});
