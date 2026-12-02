// Aplikasi Express (dipisah dari index.js supaya bisa dites tanpa membuka port).
//   /api/*    -> API (api.js)
//   /health   -> cek kesehatan (HEALTHCHECK Docker & deploy engine)
//   /*        -> frontend React hasil build (dist/), SPA fallback ke index.html
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getDb, FRONTEND_DIR, trustProxySetting } from './config.js';
import { errorHandler } from './http.js';
import { mountApi } from './api.js';

// CSP halaman HTML. Frontend hanya memuat skrip/style/font dari origin sendiri (Vite build), tanpa CDN.
// style 'unsafe-inline': atribut style dari React. Kamera scanner (getUserMedia) tidak butuh izin CSP.
// Unduhan Excel / ZIP / gambar ID card = blob:, foto karyawan = data:.
const FRONTEND_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org", // tile peta pemilih titik GPS (Leaflet)
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Header keamanan di SETIAP respons (OWASP ASVS V3). Default API: CSP 'none' + no-store. */
export function securityHeaders(req, res, next) {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Kamera (scanner barcode) & lokasi (radius GPS gudang) hanya untuk origin sendiri.
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  next();
}

/**
 * CORS: Origin hanya dipantulkan bila host-nya sama dengan host request ini (same-origin).
 * Frontend memanggil API lewat URL relatif, jadi tidak pernah butuh CORS lintas origin. JANGAN ganti ke '*'.
 */
export function sameHostCors(req, res, next) {
  const origin = req.get('origin') ?? '';
  if (origin) {
    let originHost = null;
    try {
      originHost = new URL(origin).hostname;
    } catch {
      originHost = null;
    }
    const reqHost = (req.get('host') ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
    if (originHost && originHost.replace(/^\[|\]$/g, '').toLowerCase() === reqHost) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

// Path milik API — tidak pernah dijawab frontend (tetap 404 JSON bila tidak dikenal).
const API_PREFIX = /^\/(api|health)(\/|$)/i;

function frontendStatic() {
  const indexFile = path.join(FRONTEND_DIR, 'index.html');
  if (!fs.existsSync(indexFile)) return null; // mode dev: frontend dilayani Vite

  const serve = express.static(FRONTEND_DIR, {
    index: false,
    dotfiles: 'ignore',
    setHeaders: (res, filePath) => {
      const rel = path.relative(FRONTEND_DIR, filePath).split(path.sep).join('/');
      if (rel.startsWith('assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // nama file Vite ber-hash
      } else if (rel.endsWith('.html') || rel === 'version.json') {
        res.setHeader('Cache-Control', 'no-cache');
        if (rel.endsWith('.html')) res.setHeader('Content-Security-Policy', FRONTEND_CSP);
      } else {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    },
  });

  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (API_PREFIX.test(req.path)) return next();
    return serve(req, res, (err) => {
      if (err) return next(err);
      // SPA fallback: route tanpa ekstensi -> index.html. File yang tidak ada (mis. /assets/x.js) tetap 404.
      if (path.extname(req.path)) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Security-Policy', FRONTEND_CSP);
      return res.sendFile(indexFile, (e) => (e ? next(e) : undefined));
    });
  };
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxySetting());
  app.use(securityHeaders);

  app.use('/api', sameHostCors);
  mountApi(app);

  // Cek kesehatan: ya/tidak saja, tanpa detail error / nama host. Tabel app_settings ikut dicek (= skema sudah ada).
  app.get('/health', async (req, res) => {
    let dbOk = false;
    try {
      await getDb().raw('SELECT 1 FROM app_settings LIMIT 1');
      dbOk = true;
    } catch (err) {
      console.error('[health] database tidak siap:', err.message);
    }
    res.status(dbOk ? 200 : 503).json({ status: dbOk ? 'ok' : 'error', db: dbOk });
  });

  const frontend = frontendStatic();
  if (frontend) app.use(frontend);

  app.use((req, res) => res.status(404).json({ ok: false, error: 'Endpoint tidak ditemukan' }));
  app.use(errorHandler);
  return app;
}
