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

const ATT = (id, nik, name, wh, date) => ({
  id, warehouse: wh, user_nik: nik, user_name: name, date,
  check_in_time: `${date}T00:05:00.000Z`, check_out_time: `${date}T09:00:00.000Z`, check_in_status: 'normal', notes: 'Normal - Sudah Pulang',
});
async function seed() {
  await db('attendance').insert([ATT('a1', 'MBI26-001', 'UMAR AZIZ', 'MBI', '2026-11-16'), ATT('a2', 'MAI26-001', 'SITI MAI', 'MAI', '2026-11-16')]);
}

test('backup: Excel 3-Sheet hanya Admin/Manager; scanner/coordinator/SPV ditolak', async (t) => {
  if (skip) return t.skip('PostgreSQL dev tidak menyala');
  await seed();
  for (const nik of ['MBI26-006', 'MBI26-121']) {
    const r = await call('GET', '/api/backup/rekap', undefined, await as(nik));
    assert.equal(r.status, 403, nik);
  }
  const scan = (await call('POST', '/api/auth/scanner-login', { warehouse: 'MBI' })).body.token;
  assert.equal((await call('GET', '/api/backup/rekap', undefined, scan)).status, 403);
  assert.equal((await call('GET', '/api/backup/rekap')).status, 401);

  const adm = await call('GET', '/api/backup/rekap?scope=CURRENT', undefined, await as('ADM001'));
  assert.equal(adm.status, 200);
  assert.deepEqual(adm.body.warehouses.map((w) => w.warehouse), ['MBI']);
  assert.deepEqual(adm.body.warehouses[0].attendance.map((a) => a.userNik), ['MBI26-001']);
  // admin satu gudang: MAI / ALL tidak boleh bocor
  assert.equal((await call('GET', '/api/backup/rekap?scope=MAI', undefined, tokens.ADM001)).status, 403);
  const all = await call('GET', '/api/backup/rekap?scope=ALL', undefined, tokens.ADM001);
  assert.deepEqual(all.body.warehouses.map((w) => w.warehouse), ['MBI']);
  assert.equal((await call('GET', '/api/backup/rekap?scope=XYZ', undefined, tokens.ADM001)).status, 400);

  const mgr = await call('GET', '/api/backup/rekap?scope=ALL', undefined, await as('MGR001'));
  assert.equal(mgr.status, 200);
  assert.deepEqual(mgr.body.warehouses.map((w) => w.warehouse), ['MBI', 'MAI']);
});

test('backup: cadangan .json hanya Admin, tanpa password_hash & tanpa sesi', async (t) => {
  if (skip) return t.skip();
  await seed();
  assert.equal((await call('GET', '/api/backup/export', undefined, await as('MGR001'))).status, 403);
  assert.equal((await call('GET', '/api/backup/export', undefined, await as('MBI26-121'))).status, 403);
  const r = await call('GET', '/api/backup/export', undefined, await as('ADM001'));
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.data), ['MBI']);
  const mbi = r.body.data.MBI;
  assert.equal(mbi.attendance.length, 1);
  assert.ok(mbi.users.length >= 5);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes('password_hash'));
  assert.ok(!text.includes('$2a$') && !text.includes('$2b$'));
  assert.ok(!('sessions' in mbi));
});
