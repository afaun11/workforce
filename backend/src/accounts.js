// Manajemen Hak Akses Akun (tahap 7) — port populatePermissionAccountDropdown(), renderPermissionEditor(),
// applyPermissionPreset(), saveUserPermissions(). Diperketat: hanya gudang yang boleh diakses penyunting; akun scanner
// tidak bisa diatur; penyunting non-Admin tidak bisa memberi izin yang tidak ia miliki dan tidak bisa mengubah akun
// Admin/Manager (cegah eskalasi hak akses).
import { getDb } from './config.js';
import { HttpError, ValidationError } from './http.js';
import {
  PERMISSION_DEFINITIONS, PERMISSION_KEYS, allowedWarehouses, defaultPermissions, hasPermission, isAdmin, isCoordinator, isManager,
  isScanner, isSupervisor,
} from './permissions.js';
import { initialPasswordHash } from './employees.js';

const pick = (obj) => Object.fromEntries(PERMISSION_KEYS.map((k) => [k, !!obj[k]]));
/** Nilai editor legacy: izin eksplisit (boolean) menang, sisanya bawaan peran (getDefaultPermissions). */
function editorValues(u) {
  const def = defaultPermissions(u);
  const ex = u.permissions && typeof u.permissions === 'object' ? u.permissions : {};
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, typeof ex[k] === 'boolean' ? ex[k] : !!def[k]]));
}
const rank = (u) => (isAdmin(u) ? 0 : isManager(u) ? 1 : isSupervisor(u) ? 2 : isCoordinator(u) ? 3 : 4);

export async function listPermissionAccounts(actor, actorRaw) {
  const whs = allowedWarehouses(actorRaw);
  const rows = await getDb()('users').whereIn('warehouse', whs).select('*');
  const accounts = rows
    .filter((u) => !isScanner(u))
    .sort((a, b) => rank(a) - rank(b) || (b.permissions && Object.values(b.permissions).some((v) => v === true) ? 1 : 0) - (a.permissions && Object.values(a.permissions).some((v) => v === true) ? 1 : 0) || (a.name || '').localeCompare(b.name || ''))
    .map((u) => ({
      id: u.id, nik: u.nik, name: u.name, dept: u.dept || '-', role: u.role || 'staff', outsource: u.outsource || 'Internal', warehouse: u.warehouse,
      values: editorValues(u),
      presets: {
        default_role: pick(defaultPermissions(u)),
        supervisor: pick(defaultPermissions({ ...u, role: 'supervisor' })),
        manager: pick(defaultPermissions({ ...u, role: 'manager' })),
      },
      locked: !isAdmin(actor) && (isAdmin(u) || isManager(u)),
    }));
  return { accounts, definitions: PERMISSION_DEFINITIONS, canMultiWarehouse: whs.length > 1 };
}

export async function saveUserPermissions(actor, actorRaw, userId, body) {
  const input = body?.permissions;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Data hak akses tidak valid.');
  const perms = {};
  for (const k of PERMISSION_KEYS) {
    if (typeof input[k] !== 'boolean') throw new ValidationError('Data hak akses tidak lengkap.');
    perms[k] = input[k];
  }
  const db = getDb();
  const whs = allowedWarehouses(actorRaw);
  const target = await db('users').where({ id: String(userId).slice(0, 100) }).first();
  if (!target || !whs.includes(target.warehouse) || isScanner(target)) throw new HttpError(404, 'Data akun karyawan tidak ditemukan di database.');
  if (!isAdmin(actor)) {
    if (isAdmin(target) || isManager(target)) throw new HttpError(403, 'Akses Ditolak: hanya Administrator yang dapat mengubah hak akses akun Admin / Manager.');
    const before = editorValues(target);
    const escalated = PERMISSION_KEYS.filter((k) => perms[k] && !before[k] && !hasPermission(actor, k));
    if (escalated.length) throw new HttpError(403, 'Akses Ditolak: Anda tidak dapat memberikan izin yang tidak Anda miliki sendiri.');
  }
  // Multi-gudang (saveUserPermissions legacy): perm_wh_switch -> kedua gudang; selain itu dikunci ke gudang akun.
  const multi = perms.perm_wh_switch === true;
  if (multi && whs.length < 2) throw new HttpError(403, 'Akses Ditolak: Anda tidak dapat memberikan akses multi-gudang.');
  if (multi) { perms.perm_wh_mbi = true; perms.perm_wh_mai = true; } else { perms.perm_wh_mbi = target.warehouse === 'MBI'; perms.perm_wh_mai = target.warehouse === 'MAI'; }
  const patch = {
    permissions: JSON.stringify(perms), is_multi_warehouse: multi, accessible_warehouses: multi ? ['MBI', 'MAI'] : [target.warehouse], updated_at: new Date().toISOString(),
  };
  if (Object.values(perms).some((v) => v === true) && !target.has_account) patch.has_account = true;
  if (patch.has_account && !target.password_hash) { patch.password_hash = await initialPasswordHash(); patch.must_change_password = true; }
  await db('users').where({ id: target.id }).update(patch);
  return { id: target.id, name: target.name, nik: target.nik, newAccount: !!patch.password_hash };
}
