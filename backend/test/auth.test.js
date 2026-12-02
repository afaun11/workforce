// Tes integrasi login & sesi (tahap 1) memakai database TERPISAH "wfm_test" di PostgreSQL dev
// (dibuat otomatis, diisi data contoh). Data hasil impor di wfm_db tidak disentuh.
// Bila PostgreSQL dev tidak menyala, tes ini dilewati.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import knex from 'knex';
import bcrypt from 'bcryptjs';

const TEST_DB = 'wfm_test';
process.env.PG_DATABASE = TEST_DB; // sebelum config.js dimuat (import dinamis di bawah)

let server;
let base;
let skip = false;
let db;
let closeDb;

const hash = (p) => bcrypt.hashSync(p, 4);
const FIXTURE_USERS = [
  { id: 'mbi-admin', nik: 'ADM001', name: 'Admin Gudang MBI', warehouse: 'MBI', role: 'admin', dept: 'Administrator', password_hash: hash('RahasiaAdmin1') },
  { id: 'mai-admin', nik: 'ADM-MAI', name: 'Admin Gudang MAI', warehouse: 'MAI', role: 'admin', dept: 'Administrator', password_hash: hash('adminmai123'), must_change_password: true },
  { id: 'mgr', nik: 'MGR001', name: 'EKO', warehouse: 'MBI', role: 'manager', dept: 'Management', password_hash: hash('medika123'), must_change_password: true },
  { id: 'coord', nik: 'MBI26-006', name: 'IHSAN', warehouse: 'MBI', role: 'coordinator', dept: 'Coordinator', password_hash: hash('medika123'), must_change_password: true },
  { id: 'spv', nik: 'MBI26-121', name: 'SALEH', warehouse: 'MBI', role: 'supervisor', dept: 'Supervisor', password_hash: hash('PunyaSendiri9') },
  { id: 'coord-off', nik: 'MBI26-077', name: 'NONAKTIF', warehouse: 'MBI', role: 'coordinator', status: 'inactive', password_hash: hash('PunyaSendiri9') },
  { id: 'staff', nik: 'MBI26-001', name: 'RIZKI', warehouse: 'MBI', role: 'staff', password_hash: null },
  { id: 'mbi-scanner', nik: 'ABSEN-MBI', name: 'Scanner Presensi Gudang', warehouse: 'MBI', role: 'scanner' },
  { id: 'mai-scanner', nik: 'ABSEN-MAI', name: 'Scanner Presensi Gudang', warehouse: 'MAI', role: 'scanner' },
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
  for (const f of fs.readdirSync(path.resolve(import.meta.dirname, '../../database/postgres')).filter((x) => x.endsWith('.sql')).sort()) {
    await setup.raw(fs.readFileSync(path.resolve(import.meta.dirname, '../../database/postgres', f), 'utf8'));
  }
  await setup.raw('TRUNCATE sessions, attendance, leaves, overtime, users');
  await setup('users').insert(FIXTURE_USERS);
  await setup.destroy();

  const cfg = await import('../src/config.js');
  db = cfg.getDb();
  closeDb = cfg.closeDb;
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (closeDb) await closeDb();
});

const post = (p, body, token) => fetch(base + p, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body ?? {}),
});
const pwBody = (cur, nxt) => ({ currentPassword: cur, newPassword: nxt });
const get = (p, token) => fetch(base + p, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const login = async (warehouse, identifier, password) => {
  const r = await post('/api/auth/login', { warehouse, identifier, password });
  return { status: r.status, body: await r.json() };
};

test('admin login: token, izin penuh, dikunci ke gudangnya', async (t) => {
  if (skip) return t.skip('PostgreSQL dev tidak menyala');
  const { status, body } = await login('MBI', 'ADM001', 'RahasiaAdmin1');
  assert.equal(status, 200);
  assert.ok(body.token.length >= 40);
  assert.equal(body.warehouse, 'MBI');
  assert.deepEqual(body.allowedWarehouses, ['MBI']);
  assert.equal(body.permissions.perm_emp_delete, true);
  assert.equal(body.permissions.perm_wh_switch, false);
  assert.equal(body.user.nik, 'ADM001');
  assert.equal(body.user.password_hash, undefined);
});

test('password universal admin aplikasi lama TIDAK diterima; pesan gagal generik', async (t) => {
  if (skip) return t.skip();
  for (const p of ['password123', 'admin123', 'adminmbi123']) {
    const { status, body } = await login('MBI', 'ADM001', p);
    assert.equal(status, 401);
    assert.match(body.error, /NIK \/ Username atau kata sandi salah/);
  }
  const unknown = await login('MBI', 'TIDAKADA999', 'apa-saja');
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error, (await login('MBI', 'ADM001', 'salah')).body.error);
});

test('kata kunci "admin" + gudang MAI -> admin MAI; password bawaan -> wajib ganti', async (t) => {
  if (skip) return t.skip();
  const { status, body } = await login('MAI', 'admin', 'adminmai123');
  assert.equal(status, 200);
  assert.equal(body.user.nik, 'ADM-MAI');
  assert.equal(body.mustChangePassword, true);
});

test('staff tanpa hak login & scanner lewat password ditolak (generik)', async (t) => {
  if (skip) return t.skip();
  assert.equal((await login('MBI', 'MBI26-001', 'medika123')).status, 401);
  assert.equal((await login('MBI', 'ABSEN', '')).status, 200); // kata kunci "absen" = scanner tanpa password
});

test('akun nonaktif dengan password benar -> 403 NONAKTIF', async (t) => {
  if (skip) return t.skip();
  const { status, body } = await login('MBI', 'MBI26-077', 'PunyaSendiri9');
  assert.equal(status, 403);
  assert.match(body.error, /NONAKTIF/);
});

test('akhiran NIK resmi & huruf besar/kecil password lama', async (t) => {
  if (skip) return t.skip();
  const r = await login('MBI', '121', 'PunyaSendiri9');
  assert.equal(r.status, 200);
  assert.equal(r.body.user.nik, 'MBI26-121');
  assert.equal((await login('MBI', 'mbi26-006', 'MEDIKA123')).status, 200);
});

// Penolakan endpoint data saat mustChangePassword (requirePasswordChanged) dites bersama endpoint data tahap 3+.
test('wajib ganti password: validasi password baru, ganti -> password lama tidak berlaku', async (t) => {
  if (skip) return t.skip();
  const { body } = await login('MBI', 'MBI26-006', 'medika123');
  const token = body.token;
  assert.equal(body.mustChangePassword, true);
  assert.equal((await post('/api/auth/change-password', pwBody('medika123', 'pendek'), token)).status, 400);
  assert.equal((await post('/api/auth/change-password', pwBody('medika123', 'Medika123'), token)).status, 400);
  assert.equal((await post('/api/auth/change-password', pwBody('salah', 'SandiBaru2026'), token)).status, 400);
  const ok = await post('/api/auth/change-password', pwBody('medika123', 'SandiBaru2026'), token);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).mustChangePassword, false);
  assert.equal((await login('MBI', 'MBI26-006', 'medika123')).status, 401);
  assert.equal((await login('MBI', 'MBI26-006', 'SandiBaru2026')).status, 200);
});

test('scanner 1-klik: tanpa password, tanpa izin apa pun, gudang terkunci', async (t) => {
  if (skip) return t.skip();
  const r = await post('/api/auth/scanner-login', { warehouse: 'MAI' });
  const body = await r.json();
  assert.equal(r.status, 200);
  assert.equal(body.isScanner, true);
  assert.equal(body.user.nik, 'ABSEN-MAI');
  assert.ok(Object.values(body.permissions).every((v) => v === false));
  assert.equal((await post('/api/auth/switch-warehouse', { warehouse: 'MBI' }, body.token)).status, 403);
  assert.equal((await post('/api/auth/change-password', pwBody('x', 'SandiBaru2026'), body.token)).status, 403);
  assert.equal((await post('/api/auth/scanner-login', { warehouse: 'XYZ' })).status, 400);
});

test('manager pindah gudang; coordinator tidak boleh', async (t) => {
  if (skip) return t.skip();
  const mgr = await login('MAI', 'MGR001', 'medika123');
  assert.equal(mgr.body.warehouse, 'MAI');
  const sw = await post('/api/auth/switch-warehouse', { warehouse: 'MBI' }, mgr.body.token);
  assert.equal(sw.status, 200);
  assert.equal((await sw.json()).warehouse, 'MBI');
  const spv = await login('MBI', 'MBI26-121', 'PunyaSendiri9');
  assert.equal((await post('/api/auth/switch-warehouse', { warehouse: 'MAI' }, spv.body.token)).status, 403);
});

test('sesi: /me, idle 45 menit -> 401, logout -> 401', async (t) => {
  if (skip) return t.skip();
  const a = await login('MBI', 'ADM001', 'RahasiaAdmin1');
  assert.equal((await get('/api/auth/me', a.body.token)).status, 200);
  await db('sessions').update({ last_seen_at: new Date(Date.now() - 46 * 60 * 1000).toISOString() });
  const expired = await get('/api/auth/me', a.body.token);
  assert.equal(expired.status, 401);
  assert.match((await expired.json()).error, /tidak aktif/);
  const b = await login('MBI', 'ADM001', 'RahasiaAdmin1');
  assert.equal((await post('/api/auth/logout', {}, b.body.token)).status, 200);
  assert.equal((await get('/api/auth/me', b.body.token)).status, 401);
  assert.equal((await get('/api/auth/me', 'token-palsu')).status, 401);
  assert.equal((await get('/api/auth/me')).status, 401);
});

test('8 kali gagal untuk NIK yang sama -> 429', async (t) => {
  if (skip) return t.skip();
  for (let i = 0; i < 8; i++) assert.equal((await login('MBI', 'MBI26-121', `salah-${i}`)).status, 401);
  assert.equal((await login('MBI', 'MBI26-121', 'PunyaSendiri9')).status, 429);
});

test('validasi input login', async (t) => {
  if (skip) return t.skip();
  assert.equal((await login('XXX', 'ADM001', 'x')).status, 400);
  assert.equal((await login('MBI', '', 'x')).status, 400);
  assert.equal((await login('MBI', 'ADM001', '')).status, 400);
  assert.equal((await login('MBI', 'A'.repeat(101), 'x')).status, 400);
});
