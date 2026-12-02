// =====================================================================================================
// config.js — konfigurasi server & koneksi PostgreSQL WFM Medika (pola sama dengan NIE Monitoring / PBF).
// Skema database ada di database/postgres/*.sql dan dijalankan saat volume DB dibuat / manual.
// Server tidak pernah CREATE/ALTER tabel.
// =====================================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import pg from 'pg';

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- .env (backend/.env, hanya untuk jalan lokal tanpa Docker). Variabel environment yang sudah ada menang.
const envPath = path.join(SERVER_DIR, '.env');
if (fs.existsSync(envPath)) {
  const before = { ...process.env };
  process.loadEnvFile(envPath);
  Object.assign(process.env, before);
}

export const env = (key, fallback = '') => {
  const v = process.env[key];
  return v === undefined || v === '' ? fallback : v;
};

// Hasil build React. Bila berisi index.html, Express ikut menyajikan frontend (satu image = frontend + API).
export const FRONTEND_DIR = path.resolve(env('FRONTEND_DIR', path.join(SERVER_DIR, '..', 'dist')));

/** "trust proxy" Express. Kosong = tidak percaya X-Forwarded-For. Di belakang reverse proxy WAJIB diisi. */
export function trustProxySetting() {
  const v = env('TRUST_PROXY');
  if (!v) return false;
  return /^\d+$/.test(v) ? Number(v) : v;
}

// ---- Database ------------------------------------------------------------------------------------------
// BIGINT -> angka (bila aman); DATE / TIMESTAMP -> teks apa adanya "YYYY-MM-DD[ HH:MM:SS]" (jam WIB),
// supaya frontend menerima format yang sama dengan aplikasi lama tanpa geser zona waktu.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => {
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : v;
});
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.TIMESTAMP, (v) => v);

const IDENT = /^[a-zA-Z0-9_]+$/;
function validIdent(name, label) {
  if (!IDENT.test(name)) throw new Error(`${label} tidak valid`);
  return name;
}

/**
 * TLS ke PostgreSQL. PG_SSL kosong/false = tanpa TLS (Docker lokal / jaringan internal).
 * PG_SSL=true = TLS dengan verifikasi sertifikat; PG_SSL_CA = path file CA (.crt) bila CA server tidak
 * dipercaya Node secara bawaan (Supabase: unduh "SSL certificate" di Project Settings > Database), atau isi PEM-nya.
 */
export function sslSetting() {
  const v = env('PG_SSL').toLowerCase();
  if (!v || v === 'false' || v === '0') return false;
  if (v !== 'true' && v !== '1') throw new Error('PG_SSL harus true atau false');
  // PG_SSL_CA = path file .crt, ATAU isi sertifikatnya langsung ("-----BEGIN CERTIFICATE-----...", untuk Vercel).
  const ca = env('PG_SSL_CA').trim();
  if (!ca) return { rejectUnauthorized: true };
  return { rejectUnauthorized: true, ca: ca.startsWith('-----BEGIN') ? ca.replace(/\\n/g, '\n') : fs.readFileSync(ca, 'utf8') };
}

let db = null;
/** Instance Knex. Query = db.raw('... ?', [nilai]) atau query builder — selalu berparameter. */
export function getDb() {
  db ??= knex({
    client: 'pg',
    connection: {
      host: env('PG_HOST', '127.0.0.1'),
      port: Number(env('PG_PORT', '5432')),
      user: env('PG_USER', 'postgres'),
      password: env('PG_PASSWORD'),
      database: validIdent(env('PG_DATABASE', 'wfm_db'), 'PG_DATABASE'),
      ssl: sslSetting(),
      connectionTimeoutMillis: 5000,
    },
    pool: {
      min: 0,
      max: Number(env('PG_POOL_MAX', '10')),
      // Zona waktu sesi = WIB. Lewat SET (bukan startup option "-c TimeZone") supaya juga jalan di pooler
      // Supabase (Supavisor, mode session port 5432). Mode transaction (port 6543) TIDAK didukung.
      afterCreate: (conn, done) => conn.query("SET TIME ZONE 'Asia/Jakarta'", (err) => done(err, conn)),
    },
  });
  return db;
}

export async function closeDb() {
  await db?.destroy();
  db = null;
}

/** Baris hasil SQL berparameter. q = instance Knex atau transaksi Knex. */
export async function rows(q, sql, bindings = []) {
  return (await q.raw(sql, bindings)).rows;
}

// ---- Konstanta domain (dari legacy/index.html) ---------------------------------------------------------
export const WAREHOUSES = ['MBI', 'MAI'];
export const ROLES = ['superadmin', 'admin', 'manager', 'supervisor', 'coordinator', 'scanner', 'staff'];
