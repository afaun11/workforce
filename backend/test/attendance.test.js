// Tes presensi scan (tahap 3) — aturan processAttendanceScan() aplikasi lama, dijalankan di server.
// Memakai database TERPISAH "wfm_test" (dibuat/diisi otomatis). Dilewati bila PostgreSQL dev tidak menyala.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import knex from 'knex';
import bcrypt from 'bcryptjs';

const TEST_DB = 'wfm_test';
process.env.PG_DATABASE = TEST_DB;

let skip = false;
let db;
let closeDb;
let processScan;
let resolveScannedUser;
let todayRecords;
let server;
let base;

const MBI = { lat: -6.263295, lng: 106.877066 };
const INSIDE = { lat: -6.26335, lng: 106.87712 }; // ± 8 m dari titik MBI
const OUTSIDE = { lat: -6.2700, lng: 106.8800 }; // ± 800 m
const EDGE = { lat: -6.26298, lng: 106.877066 }; // ± 35 m: dulu lolos (30 + 10 m), sekarang ditolak (radius ketat)
const USERS = [
  { id: 'u-rizki', nik: 'MBI26-002', name: 'RIZKI ELIYANSYAH', warehouse: 'MBI', role: 'staff', dept: 'Warehouse Staff', outsource: 'Staffinc', barcode_value: 'MBI26-002' },
  { id: 'u-budi', nik: 'MBI26-010', name: 'BUDI SANTOSO', warehouse: 'MBI', role: 'staff', dept: 'Picker', outsource: 'Internal' },
  { id: 'u-off', nik: 'MBI26-077', name: 'NONAKTIF', warehouse: 'MBI', role: 'staff', status: 'inactive' },
  { id: 'u-mai', nik: 'MAI26-001', name: 'SITI MAI', warehouse: 'MAI', role: 'staff' },
  { id: 'coord', nik: 'MBI26-006', name: 'IHSAN', warehouse: 'MBI', role: 'coordinator', password_hash: bcrypt.hashSync('PunyaSendiri9', 4) },
  { id: 'coord-mc', nik: 'MBI26-011', name: 'GALANG', warehouse: 'MBI', role: 'coordinator', password_hash: bcrypt.hashSync('medika123', 4), must_change_password: true },
  { id: 'mbi-scanner', nik: 'ABSEN-MBI', name: 'Scanner Presensi Gudang', warehouse: 'MBI', role: 'scanner' },
  { id: 'mbi-admin', nik: 'ADM001', name: 'Admin Gudang MBI', warehouse: 'MBI', role: 'admin', password_hash: bcrypt.hashSync('RahasiaAdmin1', 4) },
];
const scanner = USERS.find((u) => u.role === 'scanner');
const coord = USERS.find((u) => u.id === 'coord');
// Jam WIB -> Date (UTC+7)
const wib = (s) => new Date(`${s}+07:00`);
const DEFAULT_PW = 'medika123'; // kata sandi bawaan CONTOH (bukan rahasia)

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
  ({ processScan, resolveScannedUser, todayRecords } = await import('../src/attendance.js'));
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  if (skip) return;
  await db.raw('TRUNCATE sessions, attendance, users');
  await db('users').insert(USERS);
  await db('warehouses').where({ code: 'MBI' }).update({ lat: MBI.lat, lng: MBI.lng, radius_m: 30 });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (closeDb) await closeDb();
});

const scan = (o) => processScan({ actor: scanner, warehouse: 'MBI', method: 'camera', gps: INSIDE, hardware: true, ...o });

test('pencocokan kartu: NIK, spasi, pipe, JSON, URL, nama, akhiran unik', (t) => {
  if (skip) return t.skip('PostgreSQL dev tidak menyala');
  const mbi = USERS.filter((u) => u.warehouse === 'MBI');
  const mai = USERS.filter((u) => u.warehouse === 'MAI');
  for (const code of ['MBI26-002', 'mbi 26-002', 'MBI-26-002', 'MBI26-002|RIZKI ELIYANSYAH', 'RIZKI ELIYANSYAH|MBI26-002', '{"nik":"MBI26-002"}', 'https://contoh.example.com/id?nik=MBI26-002', 'Rizki Eliyansyah']) {
    assert.equal(resolveScannedUser(code, mbi, mai)?.id, 'u-rizki', code);
  }
  assert.equal(resolveScannedUser('MAI26-001', mbi, mai)?.id, 'u-mai'); // gudang lain tetap dikenali
  assert.equal(resolveScannedUser('XYZ', mbi, mai), null);
});

test('absen masuk: tepat waktu (menit 0 / 31-59) vs terlambat (menit 1-30)', async (t) => {
  if (skip) return t.skip();
  const a = await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:40') });
  assert.equal(a.kind, 'success');
  assert.equal(a.statusText, 'Tepat Waktu');
  assert.equal(a.time, '07:00:40 WIB');
  const b = await scan({ code: 'MBI26-010', type: 'check_in', now: wib('2026-11-16T07:15:00') });
  assert.equal(b.isLate, true);
  assert.equal(b.statusText, 'Terlambat');
  const rows = await db('attendance').orderBy('user_nik');
  assert.deepEqual(rows.map((r) => [r.user_nik, r.check_in_status, r.date]), [['MBI26-002', 'on_time', '2026-11-16'], ['MBI26-010', 'late', '2026-11-16']]);
});

test('scan masuk ganda -> "Sudah Absen Masuk!", tidak membuat baris baru', async (t) => {
  if (skip) return t.skip();
  await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:00') });
  const r = await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:05:00') });
  assert.equal(r.kind, 'warning');
  assert.equal(r.title, 'Sudah Absen Masuk!');
  assert.equal(await db('attendance').count({ c: '*' }).then((x) => Number(x[0].c)), 1);
});

test('absen pulang: < 4 jam minta konfirmasi; setelah itu sukses dengan durasi; lalu "Sudah Absen Pulang!"', async (t) => {
  if (skip) return t.skip();
  await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:00') });
  const early = await scan({ code: 'MBI26-002', type: 'check_out', now: wib('2026-11-16T07:00:30') });
  assert.equal(early.kind, 'confirm');
  assert.equal(early.durationText, '30 detik');
  assert.equal(early.inTimeStr, '07:00:00 WIB');
  assert.equal((await scan({ code: 'MBI26-002', type: 'check_out', now: wib('2026-11-16T09:05:00') })).durationText, '2 jam 5 menit');
  assert.equal((await db('attendance').first()).check_out_time, null, 'konfirmasi belum menyimpan apa pun');
  const out = await scan({ code: 'MBI26-002', type: 'check_out', now: wib('2026-11-16T16:05:00') });
  assert.equal(out.kind, 'success');
  assert.match(out.subtitle, /durasi kerja 9 jam 5 mnt/);
  assert.equal((await scan({ code: 'MBI26-002', type: 'check_out', now: wib('2026-11-16T16:10:00') })).title, 'Sudah Absen Pulang!');
  assert.equal((await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T17:00:00') })).title, 'Shift Hari Ini Sudah Selesai!');
});

test('shift malam lintas hari: masuk 21:35, pulang 06:01 besoknya = satu baris tanggal masuk', async (t) => {
  if (skip) return t.skip();
  await scan({ code: 'MBI26-010', type: 'check_in', now: wib('2026-11-16T21:35:00') });
  const out = await scan({ code: 'MBI26-010', type: 'check_out', now: wib('2026-11-17T06:01:00') });
  assert.equal(out.kind, 'success');
  assert.match(out.subtitle, /Shift 2026-11-16/);
  const [row] = await db('attendance');
  assert.equal(row.date, '2026-11-16');
});

test('pulang tanpa masuk -> "Belum Absen Masuk"; sesi > 18 jam ditandai Miss Scan saat masuk berikutnya', async (t) => {
  if (skip) return t.skip();
  assert.equal((await scan({ code: 'MBI26-002', type: 'check_out', now: wib('2026-11-16T16:00:00') })).title, 'Belum Absen Masuk');
  await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:00') });
  const next = await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-17T07:00:00') });
  assert.equal(next.kind, 'success');
  const rows = await db('attendance').orderBy('date');
  assert.equal(rows[0].notes, 'Miss Scan');
  assert.equal(rows[1].date, '2026-11-17');
});

test('kartu tidak terdaftar / nonaktif / beda gudang ditolak', async (t) => {
  if (skip) return t.skip();
  assert.equal((await scan({ code: 'TIDAK-ADA', type: 'check_in' })).title, 'Kartu Tidak Terdaftar');
  assert.equal((await scan({ code: 'MBI26-077', type: 'check_in' })).title, 'Kartu Berstatus Nonaktif');
  const other = await scan({ code: 'MAI26-001', type: 'check_in' });
  assert.equal(other.title, 'Beda Gudang Penempatan');
  assert.match(other.subtitle, /Gudang MAI/);
  assert.equal(await db('attendance').count({ c: '*' }).then((x) => Number(x[0].c)), 0);
});

test('absen pulang cepat yang dikonfirmasi langsung tersimpan', async (t) => {
  if (skip) return t.skip();
  await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:00') });
  const out = await scan({ code: 'MBI26-002', type: 'check_out', confirmEarly: true, now: wib('2026-11-16T08:30:00') });
  assert.equal(out.kind, 'success');
  assert.match(out.subtitle, /durasi kerja 1 jam 30 mnt/);
});

test('GPS: SEMUA scan wajib dalam radius 30 m (scanner pos, coordinator, admin) — di luar = "Di Luar Jangkauan"', async (t) => {
  if (skip) return t.skip();
  const noGps = await scan({ gps: null, code: 'MBI26-002', type: 'check_in' });
  assert.equal(noGps.title, 'Lokasi GPS Tidak Terbaca');
  assert.equal(noGps.gpsFailed, true);
  const scannerFar = await scan({ gps: OUTSIDE, code: 'MBI26-002', type: 'check_in' });
  assert.equal(scannerFar.kind, 'error');
  assert.equal(scannerFar.title, 'Di Luar Jangkauan');
  assert.match(scannerFar.subtitle, /batas radius 30 meter/);
  assert.equal(scannerFar.name, 'RIZKI ELIYANSYAH'); // notifikasi menyebut kartu siapa
  const adminFar = await processScan({ actor: { id: 'adm', nik: 'ADM001', role: 'admin', warehouse: 'MBI' }, warehouse: 'MBI', method: 'camera', gps: OUTSIDE, code: 'MBI26-002', type: 'check_in' });
  assert.equal(adminFar.title, 'Di Luar Jangkauan');
  const edge = await processScan({ actor: coord, warehouse: 'MBI', method: 'camera', gps: EDGE, code: 'MBI26-010', type: 'check_in' });
  assert.equal(edge.title, 'Di Luar Jangkauan');
  assert.equal(await db('attendance').count({ n: '*' }).first().then((r) => Number(r.n)), 0); // tidak ada yang tersimpan
  assert.equal((await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:00') })).kind, 'success');
  const near = await processScan({ actor: coord, warehouse: 'MBI', method: 'camera', gps: INSIDE, code: 'MBI26-010', type: 'check_in', now: wib('2026-11-16T07:40:00') });
  assert.equal(near.kind, 'success');
});

test('PDA / barcode gun: ketik manual ditolak; alat fisik tetap wajib dalam radius', async (t) => {
  if (skip) return t.skip();
  const manual = await scan({ method: 'gun', hardware: false, code: 'MBI26-002', type: 'check_in' });
  assert.equal(manual.title, 'Pengetikan Manual Ditolak!');
  const far = await scan({ method: 'gun', hardware: true, gps: OUTSIDE, code: 'MBI26-002', type: 'check_in' });
  assert.equal(far.title, 'Di Luar Jangkauan');
  const ok = await scan({ method: 'gun', hardware: true, code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T08:45:00') });
  assert.equal(ok.kind, 'success');
});

test('riwayat hari ini: masuk/pulang hari ini + shift berjalan < 18 jam, terbaru di atas', async (t) => {
  if (skip) return t.skip();
  await scan({ code: 'MBI26-010', type: 'check_in', now: wib('2026-11-15T22:00:00') }); // shift malam kemarin, belum pulang
  await scan({ code: 'MBI26-002', type: 'check_in', now: wib('2026-11-16T07:00:00') });
  const rows = await todayRecords('MBI', wib('2026-11-16T09:00:00'));
  assert.deepEqual(rows.map((r) => [r.userNik, r.state]), [['MBI26-002', 'ongoing'], ['MBI26-010', 'ongoing']]);
  const later = await todayRecords('MBI', wib('2026-11-17T09:00:00'));
  assert.equal(later.length, 0);
});

test('API: scanner boleh scan via HTTP; akun wajib-ganti-password ditolak; validasi input', async (t) => {
  if (skip) return t.skip();
  const post = (p, body, token) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const sc = await (await post('/api/auth/scanner-login', { warehouse: 'MBI' })).json();
  const far = await (await post('/api/attendance/scan', { code: 'MBI26-002', type: 'check_in', method: 'camera', gps: OUTSIDE }, sc.token)).json();
  assert.equal(far.result.title, 'Di Luar Jangkauan');
  const r = await post('/api/attendance/scan', { code: 'MBI26-002', type: 'check_in', method: 'camera', gps: INSIDE }, sc.token);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).result.kind, 'success');
  const today = await (await fetch(`${base}/api/attendance/today`, { headers: { Authorization: `Bearer ${sc.token}` } })).json();
  assert.equal(today.records.length, 1);
  assert.equal((await post('/api/attendance/scan', { code: '', type: 'check_in', method: 'camera' }, sc.token)).status, 400);
  assert.equal((await post('/api/attendance/scan', { code: 'X', type: 'pulang', method: 'camera' }, sc.token)).status, 400);
  assert.equal((await post('/api/attendance/scan', { code: 'X', type: 'check_in', method: 'camera' })).status, 401);
  const mc = await (await post('/api/auth/login', { warehouse: 'MBI', identifier: 'MBI26-011', password: DEFAULT_PW })).json();
  assert.equal(mc.mustChangePassword, true);
  const blocked = await post('/api/attendance/scan', { code: 'MBI26-010', type: 'check_in', method: 'camera', gps: INSIDE }, mc.token);
  assert.equal(blocked.status, 403);
});
