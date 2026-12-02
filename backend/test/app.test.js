// Tes kerangka server (tahap 0): header keamanan, /health, 404 API, CORS same-origin.
// Jalankan: npm --prefix backend test  (DB tidak wajib menyala — tes /health menerima 200 atau 503).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { closeDb } from '../src/config.js';

let server;
let base;

before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await closeDb();
});

test('header keamanan ada di setiap respons', async () => {
  const r = await fetch(`${base}/api/tidak-ada`);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
  assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('endpoint API tidak dikenal = 404 JSON', async () => {
  const r = await fetch(`${base}/api/tidak-ada`);
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { ok: false, error: 'Endpoint tidak ditemukan' });
});

test('/health menjawab ya/tidak tanpa detail', async () => {
  const r = await fetch(`${base}/health`);
  assert.ok(r.status === 200 || r.status === 503);
  const body = await r.json();
  assert.deepEqual(Object.keys(body).sort(), ['db', 'status']);
  assert.equal(body.db, r.status === 200);
});

test('CORS hanya untuk origin dengan host yang sama', async () => {
  const sameOrigin = new URL(base).origin; // server tes lokal (127.0.0.1)
  const same = await fetch(`${base}/api/x`, { headers: { Origin: sameOrigin } });
  assert.equal(same.headers.get('access-control-allow-origin'), sameOrigin);
  const other = await fetch(`${base}/api/x`, { headers: { Origin: 'https://contoh-lain.example.com' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('JSON rusak = 400 tanpa stack trace', async () => {
  const r = await fetch(`${base}/api/x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{rusak' });
  assert.equal(r.status, 400);
  const body = await r.json();
  assert.equal(body.ok, false);
  assert.deepEqual(Object.keys(body).sort(), ['error', 'ok']);
  assert.doesNotMatch(body.error, /\n\s+at |\.js:\d|SyntaxError/);
});
