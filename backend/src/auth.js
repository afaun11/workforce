// =====================================================================================================
// auth.js — login, sesi, dan pengecekan akses. Port perilaku legacy/index.html (handleLogin,
// quickLoginScannerAccount, handleForceChangePassword, sesi 45 menit) dengan perbaikan keamanan:
//   - password bcrypt (bukan teks biasa di localStorage), dicek di SERVER
//   - TIDAK ada password universal admin ('password123', 'admin123', 'adminmbi123' untuk semua admin)
//   - pencarian akun hanya pencocokan persis (NIK / nama / ID / barcode / email / no. HP) + akhiran NIK yang unik;
//     pencocokan sebagian nama (memilih user pertama yang mirip) dihapus
//   - pesan gagal generik (tidak membocorkan apakah NIK terdaftar)
//   - sesi = token acak 256-bit, DB hanya menyimpan SHA-256; habis 45 menit tidak aktif / 12 jam sejak login
// Tetap sama dengan aplikasi lama (keputusan owner): login NIK + password; kata kunci "absen"/"scanner" dan tombol
// Scanner MBI/MAI masuk ke akun scanner gudang TANPA password — sesi scanner hanya boleh endpoint presensi.
// =====================================================================================================
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getDb, WAREHOUSES } from './config.js';
import { HttpError } from './http.js';
import { FailureLimiter, clientIp } from './rate_limit.js';
import { securityLog, idFingerprint } from './security_log.js';
import {
  allowedWarehouses, effectivePermissions, hasPermission, isAdmin, isAllowedToLogin, isManagementSystemAccount, isManager,
  isScanner, withLoginOverrides,
} from './permissions.js';

export const SESSION_IDLE_MS = 45 * 60 * 1000; // aplikasi lama: 45 menit tanpa interaksi
export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 8;
const DEFAULT_PASSWORDS = new Set(['medika123', 'adminmbi123', 'adminmai123', 'password123', 'admin123']);
const GENERIC_LOGIN_FAIL = 'NIK / Username atau kata sandi salah.';

const loginFailByIp = new FailureLimiter({ max: 30, windowMs: 15 * 60 * 1000 });
const loginFailById = new FailureLimiter({ max: 8, windowMs: 15 * 60 * 1000 });
const scannerLoginByIp = new FailureLimiter({ max: 60, windowMs: 15 * 60 * 1000 });

export const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));
const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

/** Data user yang boleh dikirim ke frontend (bentuk camelCase seperti objek user aplikasi lama). */
export function publicUser(u) {
  return {
    id: u.id,
    nik: u.nik,
    name: u.name,
    warehouse: u.warehouse,
    role: u.role,
    dept: u.dept,
    outsource: u.outsource,
    phone: u.phone,
    email: u.email,
    joinDate: u.join_date,
    status: u.status,
    barcodeValue: u.barcode_value,
  };
}

/** Isi respons sesi: user + gudang aktif + izin efektif (frontend hanya menyembunyikan; server tetap mengecek). */
export function sessionPayload(user, activeWarehouse, mustChangePassword) {
  const eff = withLoginOverrides(user);
  return {
    user: publicUser(user),
    warehouse: activeWarehouse,
    allowedWarehouses: allowedWarehouses(user),
    permissions: effectivePermissions(eff),
    isScanner: isScanner(user),
    mustChangePassword: !!mustChangePassword,
  };
}

function assertWarehouse(w) {
  const wh = String(w ?? '').toUpperCase();
  if (!WAREHOUSES.includes(wh)) throw new HttpError(400, 'Gudang tidak valid');
  return wh;
}

function rateLimitGuard(req, limiter, key) {
  const wait = limiter.retryAfter(key);
  if (wait > 0) {
    req.securityNote = 'rate_limited';
    throw new HttpError(429, `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(wait / 60)} menit.`);
  }
}

// ---- Pencarian akun (port handleLogin, versi aman) -----------------------------------------------------
const SCANNER_WORD = (c) => c === 'absen' || c === 'scanner' || c.startsWith('absen') || c.startsWith('scanner');
const ADMIN_WORD = (c) =>
  ['admin', 'administrator', 'adminmbi', 'adminmai', 'adm001', 'admmai', 'admma', 'adm', 'mbiadmin', 'maiadmin'].includes(c)
  || c.includes('admin') || c.startsWith('adm00');
const MANAGER_WORD = (c) =>
  ['eko', 'manager', 'mgr', 'managereko', 'mgr001', 'mgreko', 'managermbi', 'managermai'].includes(c) || c.includes('manager');

/** Kata kunci yang langsung ke akun scanner (aplikasi lama: "absen", "scanner mai", ...). null = bukan. */
export function scannerKeywordWarehouse(identifier, selectedWh) {
  const c = cleanStr(identifier);
  if (!SCANNER_WORD(c)) return null;
  if (c.includes('mai')) return 'MAI';
  if (c.includes('mbi')) return 'MBI';
  return selectedWh;
}

const matchesExact = (u, c) =>
  cleanStr(u.nik) === c
  || cleanStr(u.name) === c
  || cleanStr(u.id) === c
  || (u.barcode_value && cleanStr(u.barcode_value) === c)
  || (u.email && (cleanStr(u.email) === c || cleanStr(u.email.split('@')[0]) === c))
  || (u.phone && cleanStr(u.phone).length >= 6 && cleanStr(u.phone) === c);

/**
 * Cari akun dari teks login. Mengembalikan { user, warehouse } atau null.
 * users = semua user (kedua gudang). selectedWh = gudang yang dipilih di layar login.
 */
export function resolveLoginUser(users, identifier, selectedWh) {
  const c = cleanStr(identifier);
  if (!c) return null;
  const inWh = users.filter((u) => u.warehouse === selectedWh);

  if (ADMIN_WORD(c)) {
    let wh = selectedWh;
    if (c.includes('mai') || ['adm-mai', 'admmai', 'maiadmin'].includes(c)) wh = 'MAI';
    else if (c.includes('mbi') || ['adm001', 'admmbi', 'mbiadmin'].includes(c)) wh = 'MBI';
    const nik = wh === 'MAI' ? 'ADM-MAI' : 'ADM001';
    const admin = users.find((u) => u.warehouse === wh && (u.nik.toUpperCase() === nik || u.role === 'admin'));
    if (admin) return { user: admin, warehouse: wh };
  }
  if (MANAGER_WORD(c)) {
    const mgr = inWh.find((u) => isManager(u)) || users.find((u) => isManager(u));
    if (mgr) return { user: mgr, warehouse: selectedWh };
  }

  const exact = inWh.filter((u) => matchesExact(u, c));
  if (exact.length) return { user: exact[0], warehouse: selectedWh };

  // Akhiran NIK: "62" / "062" -> MBI26-062 (bentuk resmi), atau akhiran lain bila hanya SATU karyawan yang cocok
  const official = `${selectedWh.toLowerCase()}26${c.padStart(3, '0')}`;
  const byOfficial = inWh.find((u) => cleanStr(u.nik) === official);
  if (byOfficial) return { user: byOfficial, warehouse: selectedWh };
  const bySuffix = inWh.filter((u) => cleanStr(u.nik).endsWith(c));
  if (bySuffix.length === 1) return { user: bySuffix[0], warehouse: selectedWh };

  // Gudang lain: hanya pencocokan persis, bukan admin, dan harus berhak login
  const otherWh = selectedWh === 'MAI' ? 'MBI' : 'MAI';
  const other = users.find((u) => u.warehouse === otherWh && matchesExact(u, c));
  if (other && isAllowedToLogin(other) && !isAdmin(other)) return { user: other, warehouse: otherWh };
  return null;
}

async function verifyPassword(user, password) {
  if (!user.password_hash || !password) return false;
  if (await bcrypt.compare(password, user.password_hash)) return true;
  // Aplikasi lama membandingkan tanpa membedakan huruf besar/kecil — tetap diterima untuk password hasil impor.
  const lowerInput = password.toLowerCase();
  return lowerInput !== password && bcrypt.compare(lowerInput, user.password_hash);
}

// ---- Sesi ----------------------------------------------------------------------------------------------
async function createSession(user, warehouse) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await getDb()('sessions').insert({
    token_hash: sha256(token),
    user_id: user.id,
    active_warehouse: warehouse,
    expires_at: new Date(now + SESSION_ABSOLUTE_MS).toISOString(),
  });
  return token;
}

async function loadUsers() {
  return getDb()('users').select('*');
}

/** POST /api/auth/login  { warehouse, identifier, password } */
export async function login(req) {
  const body = req.body ?? {};
  const selectedWh = assertWarehouse(body.warehouse);
  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body.password === 'string' ? body.password.trim() : '';
  if (!identifier) throw new HttpError(400, 'Silakan masukkan NIK atau Username Anda.');
  if (identifier.length > 100 || password.length > 200) throw new HttpError(400, 'Input terlalu panjang');

  const ip = clientIp(req);
  const idKey = cleanStr(identifier);
  rateLimitGuard(req, loginFailByIp, ip);
  rateLimitGuard(req, loginFailById, idKey);

  const scannerWh = scannerKeywordWarehouse(identifier, selectedWh);
  if (scannerWh) return scannerLogin(req, scannerWh);

  if (!password) throw new HttpError(400, 'Silakan masukkan kata sandi akun Anda.');

  const users = await loadUsers();
  const found = resolveLoginUser(users, identifier, selectedWh);
  const failed = (reason) => {
    loginFailByIp.hit(ip);
    loginFailById.hit(idKey);
    securityLog('login_failed', req, { reason, id_fp: idFingerprint(idKey) });
    throw new HttpError(401, `${GENERIC_LOGIN_FAIL} Karyawan staff melakukan absensi lewat Scanner Presensi Gudang.`);
  };
  if (!found) failed('not_found');
  const { user } = found;
  if (isScanner(user)) failed('scanner_via_password');
  if (!isAllowedToLogin(user)) failed('no_login_right');
  if (!(await verifyPassword(user, password))) failed('bad_password');
  if (!isManagementSystemAccount(user) && user.status === 'inactive') {
    securityLog('login_failed', req, { reason: 'inactive', user_target: user.id });
    throw new HttpError(403, `Akun "${user.name}" (NIK: ${user.nik}) berstatus NONAKTIF. Silakan hubungi Tim HRD / Admin Gudang untuk mengaktifkan kembali akun Anda.`);
  }

  loginFailById.reset(idKey);
  const allowed = allowedWarehouses(user);
  const warehouse = allowed.includes(found.warehouse) ? found.warehouse : user.warehouse;
  const token = await createSession(user, warehouse);
  securityLog('login_success', req, { user_target: user.id, warehouse });
  return { ok: true, token, ...sessionPayload(user, warehouse, user.must_change_password) };
}

/** POST /api/auth/scanner-login { warehouse } — akun scanner gudang, tanpa password (pengecualian owner). */
export async function scannerLogin(req, whArg) {
  const warehouse = assertWarehouse(whArg ?? req.body?.warehouse);
  const ip = clientIp(req);
  rateLimitGuard(req, scannerLoginByIp, ip);
  scannerLoginByIp.hit(ip);
  const user = await getDb()('users').where({ warehouse, role: 'scanner' }).orderBy('id').first();
  if (!user) throw new HttpError(404, `Akun scanner Gudang ${warehouse} belum ada.`);
  const token = await createSession(user, warehouse);
  securityLog('scanner_login', req, { user_target: user.id, warehouse });
  return { ok: true, token, ...sessionPayload(user, warehouse, false) };
}

/** Middleware: Bearer token -> req.user (dengan penyesuaian login), req.session. Sesi kedaluwarsa = 401. */
export async function authenticate(req, res, next) {
  try {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token || token.length > 200) throw new HttpError(401, 'Silakan login terlebih dahulu.');
    const db = getDb();
    const hash = sha256(token);
    const row = await db('sessions as s').join('users as u', 'u.id', 's.user_id')
      .where('s.token_hash', hash)
      .select('u.*', 's.active_warehouse', 's.last_seen_at', 's.expires_at', 's.created_at as session_created_at')
      .first();
    if (!row) throw new HttpError(401, 'Sesi tidak ditemukan, silakan login ulang.');
    const now = Date.now();
    if (new Date(row.expires_at).getTime() <= now || new Date(row.last_seen_at).getTime() + SESSION_IDLE_MS <= now) {
      await db('sessions').where({ token_hash: hash }).del();
      req.securityNote = 'session_expired';
      throw new HttpError(401, 'Sesi berakhir karena tidak aktif. Silakan login ulang.');
    }
    if (!isManagementSystemAccount(row) && row.status === 'inactive') {
      await db('sessions').where({ user_id: row.id }).del();
      throw new HttpError(401, 'Akun sudah dinonaktifkan.');
    }
    if (now - new Date(row.last_seen_at).getTime() > 60_000) {
      await db('sessions').where({ token_hash: hash }).update({ last_seen_at: new Date(now).toISOString() });
    }
    const { active_warehouse: activeWarehouse, last_seen_at: _ls, expires_at: _ex, session_created_at: _sc, ...user } = row;
    req.user = withLoginOverrides(user);
    req.rawUser = user;
    req.session = { tokenHash: hash, warehouse: activeWarehouse };
    next();
  } catch (err) {
    next(err);
  }
}

/** Wajib ganti password dulu sebelum memakai fitur lain. */
export function requirePasswordChanged(req, res, next) {
  if (req.user?.must_change_password) return next(new HttpError(403, 'Silakan ganti kata sandi bawaan Anda terlebih dahulu.'));
  return next();
}

/** Sesi scanner hanya boleh endpoint presensi — pasang di semua router selain presensi. */
export function blockScanner(req, res, next) {
  if (isScanner(req.user)) return next(new HttpError(403, 'Akun scanner hanya untuk presensi.'));
  return next();
}

export function requirePermission(...keys) {
  return (req, res, next) => {
    if (keys.some((k) => hasPermission(req.user, k))) return next();
    req.securityExtra = { permission: keys.join('|') };
    return next(new HttpError(403, 'Anda tidak memiliki hak akses untuk fitur ini.'));
  };
}

/**
 * Pola aplikasi lama `isAdmin || isManager || hasPermission(key)` — Admin & Manager selalu boleh, akun lain butuh
 * salah satu izin. Dipakai untuk fitur karyawan / ID card / GPS.
 */
export function requireCapability(...keys) {
  return (req, res, next) => {
    if (isAdmin(req.user) || isManager(req.user) || keys.some((k) => hasPermission(req.user, k))) return next();
    req.securityExtra = { permission: keys.join('|') };
    return next(new HttpError(403, 'Akses Ditolak: Anda tidak memiliki izin untuk fitur ini.'));
  };
}

export const hasCapability = (user, ...keys) => isAdmin(user) || isManager(user) || keys.some((k) => hasPermission(user, k));

/** Gudang yang dimaksud request (default = gudang aktif sesi) — harus termasuk gudang yang boleh dibuka. */
export function requestWarehouse(req, requested) {
  const wh = requested ? assertWarehouse(requested) : req.session.warehouse;
  if (!allowedWarehouses(req.rawUser).includes(wh)) throw new HttpError(403, `Anda tidak memiliki akses ke Gudang ${wh}.`);
  return wh;
}

/** POST /api/auth/logout */
export async function logout(req) {
  await getDb()('sessions').where({ token_hash: req.session.tokenHash }).del();
  return { ok: true };
}

/** GET /api/auth/me */
export function me(req) {
  return { ok: true, ...sessionPayload(req.rawUser, req.session.warehouse, req.rawUser.must_change_password) };
}

/** POST /api/auth/switch-warehouse { warehouse } */
export async function switchWarehouse(req) {
  const wh = requestWarehouse(req, req.body?.warehouse);
  await getDb()('sessions').where({ token_hash: req.session.tokenHash }).update({ active_warehouse: wh });
  return { ok: true, ...sessionPayload(req.rawUser, wh, req.rawUser.must_change_password) };
}

/** POST /api/auth/change-password { currentPassword, newPassword } */
export async function changePassword(req) {
  const user = req.rawUser;
  if (isScanner(user)) throw new HttpError(403, 'Akun scanner tidak memakai kata sandi.');
  const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
  const next = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
  if (next.length < MIN_PASSWORD_LENGTH) throw new HttpError(400, `Password baru minimal ${MIN_PASSWORD_LENGTH} karakter!`);
  if (Buffer.byteLength(next, 'utf8') > 72) throw new HttpError(400, 'Password baru terlalu panjang (maks. 72 karakter).');
  if (DEFAULT_PASSWORDS.has(next.toLowerCase())) throw new HttpError(400, 'Jangan memakai kata sandi bawaan. Buat kata sandi pribadi.');
  if (!(await verifyPassword(user, current))) {
    securityLog('password_change_failed', req, { user_target: user.id });
    throw new HttpError(400, 'Kata sandi saat ini salah.');
  }
  const hash = await bcrypt.hash(next, 10);
  const db = getDb();
  await db.transaction(async (trx) => {
    await trx('users').where({ id: user.id }).update({ password_hash: hash, must_change_password: false, has_account: true, updated_at: db.fn.now() });
    // Sesi lain milik user ini diakhiri; sesi sekarang tetap jalan.
    await trx('sessions').where({ user_id: user.id }).whereNot({ token_hash: req.session.tokenHash }).del();
  });
  securityLog('password_changed', req, { user_target: user.id });
  return { ok: true, ...sessionPayload({ ...user, must_change_password: false }, req.session.warehouse, false) };
}
