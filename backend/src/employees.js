// =====================================================================================================
// employees.js — master karyawan. Port dari legacy/index.html:
//   renderEmployeeTable(), handleManualAddEmployee(), generateUniqueNIK(), handleSaveEditEmployee(),
//   toggleEmployeeStatus()/deactivateSelectedEmployees(), deleteSingleEmployee()/deleteSelectedEmployees(),
//   deleteAllEmployees(), handleExcelUpload() (bagian pencocokan & simpan), changeWarehouseGPSRadius().
// Akun sistem (admin, manager, scanner) tidak tampil & tidak bisa diubah lewat menu ini (sama dengan aplikasi lama).
// Tambalan data tulisan tangan di aplikasi lama (mis. nama tertentu -> NIK tertentu) TIDAK dibawa.
// =====================================================================================================
import bcrypt from 'bcryptjs';
import { env, getDb, WAREHOUSES } from './config.js';
import { HttpError, ValidationError } from './http.js';
import { defaultPermissions, isAdmin, isManagementSystemAccount, canAccessMultiWarehouse } from './permissions.js';

export const OUTSOURCES = ['ADP', 'Staffinc', 'Internal'];
// Password awal akun manajemen baru / akun tanpa password (aplikasi lama: password bawaan tetap di kode).
// Dari env, wajib diganti saat login pertama (must_change_password).
export function initialPasswordHash() {
  const pw = env('EMPLOYEE_INITIAL_PASSWORD', '');
  if (pw.length < 8) throw new HttpError(500, 'Password awal akun belum diatur di server. Hubungi Tech.');
  return bcrypt.hash(pw, 10);
}

const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));

/** normalizeOSName(): hanya ADP / Staffinc / Internal. */
export function normalizeOutsource(os) {
  const c = cleanStr(os);
  if (c.includes('adp')) return 'ADP';
  if (c.includes('staffinc') || c.includes('staffing')) return 'Staffinc';
  return 'Internal';
}

/** Posisi + departemen -> { role, dept } (aturan handleManualAddEmployee / handleSaveEditEmployee). */
export function resolveRoleDept(role, deptRaw, { allowAdmin = false } = {}) {
  const r = String(role || 'staff').toLowerCase();
  const d = String(deptRaw || '').trim().toLowerCase();
  if (r === 'supervisor' || d.includes('supervisor') || d === 'spv') return { role: 'supervisor', dept: 'Supervisor' };
  if (r === 'coordinator' || /coordinator|koordinator|cordinator/.test(d)) return { role: 'coordinator', dept: 'Coordinator' };
  if (r === 'admin' && allowAdmin) return { role: 'admin', dept: 'Administrator' };
  const keep = String(deptRaw || '').trim();
  return { role: 'staff', dept: keep && keep.toLowerCase() !== 'warehouse staff' ? keep.slice(0, 60) : 'Warehouse Staff' };
}

const isManagementRole = (role) => ['supervisor', 'coordinator', 'admin'].includes(role);

/** Izin yang disimpan saat posisi diatur (aplikasi lama: getDefaultPermissions + tambahan per posisi + multi-gudang). */
export function permissionsForRole(user, existing = null) {
  const perms = { ...(existing || {}), ...defaultPermissions(user) };
  if (user.role === 'supervisor') {
    Object.assign(perms, {
      perm_approve_leave_spv: true, perm_approve_ot_spv: true, perm_reject_submission: true, perm_submit_batch_ot: true,
      perm_submit_leave_staff: true, perm_emp_view: true, perm_emp_add: true, perm_emp_edit: true, perm_emp_download_excel: true,
      perm_rep_records: true, perm_rep_matrix: true, perm_rep_workhours: true, perm_rep_leaves: true, perm_rep_ot: true,
      perm_rep_copy_matrix: true, perm_rep_download_excel: true, perm_idcard_single: true, perm_idcard_batch_a4: true,
      perm_idcard_qr_location: true, perm_sys_manage_permissions: true, perm_approve_leave_mgr: false, perm_approve_ot_mgr: false,
    });
  } else if (user.role === 'coordinator') {
    Object.assign(perms, {
      perm_approve_leave_spv: false, perm_approve_ot_spv: false, perm_approve_leave_mgr: false, perm_approve_ot_mgr: false,
      perm_reject_submission: false, perm_submit_batch_ot: true, perm_submit_leave_staff: true, perm_emp_view: true,
      perm_rep_records: true, perm_rep_matrix: true, perm_rep_workhours: true, perm_rep_leaves: true, perm_rep_ot: true,
    });
  }
  if (user.is_multi_warehouse) Object.assign(perms, { perm_wh_switch: true, perm_wh_mbi: true, perm_wh_mai: true });
  return perms;
}

/** Baris users -> bentuk API (camelCase seperti objek karyawan aplikasi lama). */
export function publicEmployee(u) {
  return {
    id: u.id,
    nik: u.nik,
    name: u.name,
    dept: u.dept,
    outsource: u.outsource,
    phone: u.phone,
    email: u.email,
    joinDate: u.join_date,
    role: u.role,
    status: u.status,
    warehouse: u.warehouse,
    hasAccount: u.has_account,
    isMultiWarehouse: u.is_multi_warehouse === true,
  };
}

// ---- Validasi ------------------------------------------------------------------------------------------
const str = (v, max, label, { required = false } = {}) => {
  const s = typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim();
  if (required && !s) throw new HttpError(400, `${label} wajib diisi`);
  if (s.length > max) throw new HttpError(400, `${label} terlalu panjang (maks. ${max} karakter)`);
  return s;
};
const NIK_RE = /^[A-Z0-9][A-Z0-9._-]{0,29}$/;
function nikOf(v, { required = false } = {}) {
  const s = str(v, 30, 'NIK', { required }).toUpperCase();
  if (s && !NIK_RE.test(s)) throw new HttpError(400, 'Format NIK tidak valid (huruf, angka, titik, strip)');
  return s;
}
function dateOf(v, label, { required = false } = {}) {
  const s = str(v, 10, label, { required });
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(s).getTime())) throw new HttpError(400, `${label} tidak valid`);
  return s;
}
function emailOf(v) {
  const s = str(v, 120, 'Email');
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new HttpError(400, 'Format email tidak valid');
  return s;
}

export function parseEmployeeBody(b, { forEdit = false, actor } = {}) {
  const body = b ?? {};
  const out = {
    name: str(body.name, 120, 'Nama Karyawan', { required: true }),
    nik: nikOf(body.nik, { required: forEdit }),
    ...resolveRoleDept(body.role, body.dept, { allowAdmin: forEdit && isAdmin(actor) }),
    outsource: normalizeOutsource(body.outsource),
    phone: str(body.phone, 30, 'No Telpon', { required: true }),
    email: emailOf(body.email),
    joinDate: dateOf(body.joinDate, 'JOIN DATE', { required: true }),
    multiWarehouse: body.multiWarehouse === true,
    password: typeof body.password === 'string' ? body.password.trim() : '',
  };
  if (String(body.role || '').toLowerCase() === 'admin' && out.role !== 'admin') {
    throw new HttpError(403, 'Hanya Administrator yang boleh memberi posisi Admin.');
  }
  if (out.password && (out.password.length < 8 || Buffer.byteLength(out.password, 'utf8') > 72)) {
    throw new HttpError(400, 'Password baru minimal 8 karakter (maks. 72).');
  }
  return out;
}

/** generateUniqueNIK(): <GUDANG><YY>-<urut 3 digit>, lanjut dari nomor terbesar yang ada. */
/** 2 digit tahun menurut WIB (server Vercel/Docker bisa UTC). */
const wibYear2 = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).slice(2, 4);

export function nextNik(existingNiks, warehouse, now = new Date()) {
  const prefix = `${warehouse}${wibYear2(now)}-`;
  const taken = new Set(existingNiks.map((n) => String(n).toUpperCase()));
  let max = 0;
  for (const n of taken) {
    const num = n.startsWith(prefix) ? Number.parseInt(n.slice(prefix.length), 10) : /^\d+$/.test(n) ? Number.parseInt(n, 10) : NaN;
    if (!Number.isNaN(num) && num > max) max = num;
  }
  let next = max + 1;
  let candidate = `${prefix}${String(next).padStart(3, '0')}`;
  while (taken.has(candidate)) candidate = `${prefix}${String(++next).padStart(3, '0')}`;
  return candidate;
}

const newId = (wh) => `${wh.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const json = (v) => (v === null || v === undefined ? null : JSON.stringify(v));

// ---- Operasi -------------------------------------------------------------------------------------------
export async function listEmployees(warehouse) {
  const rows = await getDb()('users').where({ warehouse }).select('*');
  return rows
    .filter((u) => !isManagementSystemAccount(u))
    .sort((a, b) => String(a.nik).localeCompare(String(b.nik), undefined, { numeric: true, sensitivity: 'base' }))
    .map(publicEmployee);
}

async function nikTaken(trx, nik, exceptId = null) {
  const q = trx('users').whereRaw('upper(nik) = ?', [nik]);
  if (exceptId) q.whereNot({ id: exceptId });
  return q.first('id', 'name');
}

export async function addEmployee(warehouse, input) {
  const db = getDb();
  return db.transaction(async (trx) => {
    let nik = input.nik;
    if (nik) {
      const dup = await nikTaken(trx, nik);
      if (dup) throw new ValidationError(`NIK "${nik}" sudah digunakan oleh karyawan: ${dup.name}. Silakan kosongkan kolom NIK agar sistem membuatkan NIK otomatis yang unik, atau gunakan NIK yang berbeda.`);
    } else {
      const niks = (await trx('users').where({ warehouse }).select('nik')).map((r) => r.nik);
      nik = nextNik(niks, warehouse);
    }
    const mgmt = isManagementRole(input.role);
    const row = {
      id: newId(warehouse),
      nik,
      name: input.name,
      warehouse,
      role: input.role,
      dept: input.dept,
      outsource: input.outsource,
      phone: input.phone,
      email: input.email,
      join_date: input.joinDate,
      status: 'active',
      barcode_value: nik,
      has_account: mgmt,
      password_hash: mgmt ? await initialPasswordHash() : null,
      must_change_password: mgmt,
      is_multi_warehouse: input.multiWarehouse,
      accessible_warehouses: input.multiWarehouse ? ['MBI', 'MAI'] : [warehouse],
    };
    row.permissions = mgmt ? json(permissionsForRole(row)) : null;
    await trx('users').insert(row);
    return { employee: publicEmployee(row), hasAccount: mgmt };
  });
}

/** handleSaveEditEmployee(): ubah data + reset izin ke bawaan posisi + perbarui riwayat bila NIK/nama/dept berubah. */
export async function updateEmployee(id, input, { actorWarehouses }) {
  const db = getDb();
  return db.transaction(async (trx) => {
    const cur = await trx('users').where({ id }).forUpdate().first();
    if (!cur || isManagementSystemAccount(cur)) throw new HttpError(404, 'Karyawan tidak ditemukan.');
    if (!actorWarehouses.includes(cur.warehouse)) throw new HttpError(403, `Anda tidak memiliki akses ke Gudang ${cur.warehouse}.`);
    const dup = await nikTaken(trx, input.nik, id);
    if (dup) throw new ValidationError(`NIK "${input.nik}" sudah digunakan oleh karyawan: ${dup.name}. Silakan gunakan NIK yang berbeda agar tidak terjadi duplikasi NIK.`);

    const mgmt = isManagementRole(input.role);
    const patch = {
      name: input.name,
      nik: input.nik,
      barcode_value: input.nik,
      role: input.role,
      dept: input.dept,
      outsource: input.outsource,
      phone: input.phone,
      email: input.email,
      join_date: input.joinDate,
      has_account: mgmt,
      updated_at: new Date().toISOString(),
    };
    if (mgmt) {
      if (input.password) {
        patch.password_hash = await bcrypt.hash(input.password, 10);
        patch.must_change_password = true; // password dari admin = sementara, wajib diganti pemilik akun
      } else if (!cur.password_hash) {
        patch.password_hash = await initialPasswordHash();
        patch.must_change_password = true;
      }
    } else {
      patch.password_hash = null;
      patch.must_change_password = false;
    }
    const merged = { ...cur, ...patch };
    const multi = cur.is_multi_warehouse === true || canAccessMultiWarehouse(cur);
    merged.is_multi_warehouse = multi;
    patch.is_multi_warehouse = multi;
    patch.accessible_warehouses = multi ? ['MBI', 'MAI'] : [cur.warehouse];
    patch.permissions = json(permissionsForRole(merged, cur.permissions));
    await trx('users').where({ id }).update(patch);

    // Akun turun menjadi staff / password direset -> sesi lama diakhiri
    if (!mgmt || input.password) await trx('sessions').where({ user_id: id }).del();

    if (cur.nik !== input.nik || cur.name !== input.name || cur.dept !== input.dept) {
      const match = (q) => q.where({ user_id: id }).orWhere({ user_nik: cur.nik });
      await trx('attendance').where(match).update({ user_nik: input.nik, user_name: input.name, user_id: id, dept: input.dept });
      await trx('leaves').where(match).update({ user_nik: input.nik, user_name: input.name, user_id: id });
      await trx('overtime').where(match).update({ user_nik: input.nik, user_name: input.name, user_id: id, dept: input.dept });
    }
    return publicEmployee({ ...cur, ...patch });
  });
}

function idList(body) {
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x) => typeof x === 'string' && x.length <= 100) : [];
  if (!ids.length) throw new HttpError(400, 'Pilih minimal 1 karyawan dengan mencentang kotak di tabel.');
  if (ids.length > 2000) throw new HttpError(400, 'Terlalu banyak data dipilih');
  return [...new Set(ids)];
}

/** Hanya karyawan biasa di gudang yang boleh dibuka aktor. */
async function targetRows(trx, ids, warehouses) {
  const rows = await trx('users').whereIn('id', ids).whereIn('warehouse', warehouses);
  return rows.filter((u) => !isManagementSystemAccount(u));
}

export async function setStatus(body, warehouses) {
  const status = body?.status === 'active' ? 'active' : body?.status === 'inactive' ? 'inactive' : null;
  if (!status) throw new HttpError(400, 'Status tidak valid');
  const ids = idList(body);
  return getDb().transaction(async (trx) => {
    const rows = await targetRows(trx, ids, warehouses);
    if (!rows.length) throw new HttpError(404, 'Data karyawan tidak ditemukan.');
    await trx('users').whereIn('id', rows.map((r) => r.id)).update({ status, updated_at: new Date().toISOString() });
    if (status === 'inactive') await trx('sessions').whereIn('user_id', rows.map((r) => r.id)).del();
    return { changed: rows.length, status };
  });
}

export async function deleteEmployees(body, warehouses) {
  const ids = idList(body);
  return getDb().transaction(async (trx) => {
    const rows = await targetRows(trx, ids, warehouses);
    if (!rows.length) throw new HttpError(404, 'Data karyawan tidak ditemukan.');
    await trx('users').whereIn('id', rows.map((r) => r.id)).del(); // sesi ikut terhapus (ON DELETE CASCADE)
    return { deleted: rows.length, names: rows.map((r) => `${r.name} (${r.nik})`) };
  });
}

/** deleteAllEmployees(): kosongkan karyawan biasa satu gudang, akun sistem dipertahankan. */
export async function deleteAllEmployees(warehouse) {
  return getDb().transaction(async (trx) => {
    const rows = (await trx('users').where({ warehouse })).filter((u) => !isManagementSystemAccount(u));
    if (rows.length) await trx('users').whereIn('id', rows.map((r) => r.id)).del();
    return { deleted: rows.length };
  });
}

// ---- Impor Excel ---------------------------------------------------------------------------------------
const PLACEHOLDER_NAME = /^karyawan\s*(baru)?\s*(\(.*\))?$/i;

function parseImportRows(body) {
  const mode = body?.mode === 'merge' ? 'merge' : body?.mode === 'replace' ? 'replace' : null;
  if (!mode) throw new HttpError(400, 'Mode impor tidak valid');
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  if (!rows.length) throw new HttpError(400, 'Tidak ada baris data karyawan yang ditemukan pada file Excel.');
  if (rows.length > 3000) throw new HttpError(400, 'File terlalu besar (maks. 3000 baris).');
  return {
    mode,
    rows: rows.map((r, i) => {
      try {
        const rd = resolveRoleDept(r.role, r.dept);
        return {
          idSystem: str(r.idSystem, 100, 'ID System'),
          name: str(r.name, 120, 'Nama'),
          rawNik: str(r.nik, 30, 'NIK').toUpperCase(),
          ...rd,
          outsource: normalizeOutsource(r.outsource),
          phone: str(r.phone, 30, 'No Telpon') || '-',
          email: (() => { const e = str(r.email, 120, 'Email'); return e.includes('@') ? e : ''; })(),
          joinDate: /^\d{4}-\d{2}-\d{2}$/.test(String(r.joinDate || '')) ? r.joinDate : null,
        };
      } catch (err) {
        throw new HttpError(400, `Baris ${i + 1}: ${err.message}`);
      }
    }),
  };
}

/**
 * handleExcelUpload() bagian simpan. Pencocokan: ID System -> nama sama -> NIK sama (hanya bila nama lama bukan
 * nama orang). NIK dari Excel dipakai apa adanya (angka murni -> <GUDANG><YY>-<3 digit>); kosong -> nomor berikutnya.
 * mode 'replace' = karyawan yang tidak ada di file DIHAPUS (aplikasi lama: >= 10 baris selalu mode ini).
 */
export async function importEmployees(warehouse, body) {
  const { mode, rows } = parseImportRows(body);
  const db = getDb();
  const pwHash = await initialPasswordHash();
  return db.transaction(async (trx) => {
    const all = await trx('users').select('*');
    const existing = all.filter((u) => u.warehouse === warehouse && !isManagementSystemAccount(u));
    const otherNiks = new Set(all.filter((u) => u.warehouse !== warehouse || isManagementSystemAccount(u)).map((u) => u.nik.toUpperCase()));
    const prefix = `${warehouse}${wibYear2(new Date())}-`;
    let maxSeq = 0;
    const bump = (n) => {
      const s = String(n || '').toUpperCase();
      const num = s.startsWith(prefix) ? Number.parseInt(s.slice(prefix.length), 10) : /^\d+$/.test(s) ? Number.parseInt(s, 10) : NaN;
      if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
    };
    existing.forEach((u) => bump(u.nik));
    rows.forEach((r) => bump(r.rawNik));

    const assigned = new Set(otherNiks);
    const matched = new Set();
    const seen = new Set();
    const ops = [];
    let updated = 0;
    let added = 0;
    for (const item of rows) {
      const key = item.idSystem || item.rawNik || cleanStr(item.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      let match = null;
      if (item.idSystem) match = existing.find((u) => u.id === item.idSystem && !matched.has(u.id));
      if (!match && item.name) match = existing.find((u) => cleanStr(u.name) === cleanStr(item.name) && !matched.has(u.id));
      if (!match && item.rawNik) {
        match = existing.find((u) => u.nik.toUpperCase() === item.rawNik && PLACEHOLDER_NAME.test(u.name) && !matched.has(u.id));
      }
      let nik = item.rawNik ? (/^\d+$/.test(item.rawNik) ? `${prefix}${item.rawNik.padStart(3, '0')}` : item.rawNik) : (match?.nik || '');
      if (!nik) {
        do { nik = `${prefix}${String(++maxSeq).padStart(3, '0')}`; } while (assigned.has(nik));
      }
      if (assigned.has(nik)) throw new ValidationError(`NIK "${nik}" muncul lebih dari sekali / sudah dipakai akun lain. Perbaiki file Excel lalu ulangi.`);
      assigned.add(nik);
      const mgmt = isManagementRole(item.role);
      if (match) {
        matched.add(match.id);
        ops.push({ kind: 'update', id: match.id, oldNik: match.nik, oldName: match.name, item, nik, mgmt, hadPassword: !!match.password_hash });
        updated++;
      } else {
        ops.push({ kind: 'insert', item, nik, mgmt });
        added++;
      }
    }

    const removed = mode === 'replace' ? existing.filter((u) => !matched.has(u.id)) : [];
    if (mode === 'merge') {
      const kept = new Map(existing.filter((u) => !matched.has(u.id)).map((u) => [u.nik.toUpperCase(), u.name]));
      const clash = ops.find((o) => kept.has(o.nik));
      if (clash) throw new ValidationError(`NIK "${clash.nik}" di file Excel sudah dipakai karyawan lain: ${kept.get(clash.nik)}. Perbaiki file Excel lalu ulangi.`);
    }
    // Hapus dulu (membebaskan NIK lama), lalu ubah NIK yang cocok lewat NIK sementara agar tidak bentrok saat tukar NIK
    if (removed.length) await trx('users').whereIn('id', removed.map((u) => u.id)).del();
    for (const op of ops.filter((o) => o.kind === 'update' && o.oldNik !== o.nik)) {
      await trx('users').where({ id: op.id }).update({ nik: `__TMP__${op.id}`.slice(0, 60) });
    }
    const now = new Date().toISOString();
    for (const op of ops) {
      const base = {
        nik: op.nik,
        barcode_value: op.nik,
        role: op.item.role,
        dept: op.item.dept,
        outsource: op.item.outsource,
        phone: op.item.phone,
        email: op.item.email,
        join_date: op.item.joinDate,
        has_account: op.mgmt,
        warehouse,
        updated_at: now,
      };
      if (op.kind === 'update') {
        const patch = { ...base };
        if (op.item.name && !PLACEHOLDER_NAME.test(op.item.name)) patch.name = op.item.name;
        if (op.mgmt && !op.hadPassword) Object.assign(patch, { password_hash: pwHash, must_change_password: true });
        if (!op.mgmt) Object.assign(patch, { password_hash: null, must_change_password: false });
        await trx('users').where({ id: op.id }).update(patch);
        const newName = patch.name || op.oldName;
        if (op.oldNik !== op.nik || newName !== op.oldName) {
          const m = (q) => q.where({ user_id: op.id }).orWhere({ user_nik: op.oldNik });
          for (const t of ['attendance', 'leaves', 'overtime']) await trx(t).where(m).update({ user_nik: op.nik, user_name: newName, user_id: op.id });
        }
      } else {
        await trx('users').insert({
          id: op.item.idSystem && !all.some((u) => u.id === op.item.idSystem) ? op.item.idSystem : newId(warehouse),
          name: op.item.name || `Karyawan Baru (${op.nik})`,
          status: 'active',
          password_hash: op.mgmt ? pwHash : null,
          must_change_password: op.mgmt,
          ...base,
          created_at: now,
        });
      }
    }
    return { mode, total: rows.length, updated, added, removed: removed.length };
  });
}

// ---- GPS gudang ----------------------------------------------------------------------------------------
export const GPS_RADIUS_OPTIONS = [15, 30, 50, 75, 100, 150, 200, 300, 500];
export const GPS_RADIUS_MIN = 10;
export const GPS_RADIUS_MAX = 1000;
// Batas kasar wilayah Indonesia — menolak salah ketik / lintang-bujur tertukar.
const ID_BOUNDS = { latMin: -11.5, latMax: 6.5, lngMin: 94, lngMax: 141.5 };

function radiusOf(v) {
  const r = Number(v);
  if (!Number.isInteger(r) || r < GPS_RADIUS_MIN || r > GPS_RADIUS_MAX) {
    throw new HttpError(400, `Radius harus bilangan bulat ${GPS_RADIUS_MIN}–${GPS_RADIUS_MAX} meter`);
  }
  return r;
}
function coordOf(v, label, min, max) {
  const n = typeof v === 'string' ? Number(v.trim()) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new HttpError(400, `${label} tidak valid`);
  if (n < min || n > max) throw new HttpError(400, `${label} di luar wilayah Indonesia — periksa lagi titiknya (lintang/bujur tertukar?)`);
  return Math.round(n * 1e7) / 1e7;
}

/** Ubah radius saja (pilihan cepat di kartu GPS). */
export async function setWarehouseRadius(warehouse, radius, actorName) {
  const r = radiusOf(radius);
  if (!WAREHOUSES.includes(warehouse)) throw new HttpError(400, 'Gudang tidak valid');
  await getDb()('warehouses').where({ code: warehouse }).update({ radius_m: r, updated_by: actorName, updated_at: new Date().toISOString() });
  return getDb()('warehouses').where({ code: warehouse }).first();
}

/** Ubah titik (dari peta / input manual) + radius sekaligus. Owner 2 Des 2026: titik tidak lagi dikunci. */
export async function setWarehouseLocation(warehouse, body, actorName) {
  if (!WAREHOUSES.includes(warehouse)) throw new HttpError(400, 'Gudang tidak valid');
  const lat = coordOf(body?.lat, 'Latitude', ID_BOUNDS.latMin, ID_BOUNDS.latMax);
  const lng = coordOf(body?.lng, 'Longitude', ID_BOUNDS.lngMin, ID_BOUNDS.lngMax);
  const r = radiusOf(body?.radius);
  await getDb()('warehouses').where({ code: warehouse }).update({ lat, lng, radius_m: r, updated_by: actorName, updated_at: new Date().toISOString() });
  return getDb()('warehouses').where({ code: warehouse }).first();
}
