// =====================================================================================================
// normalize.js — ubah data mentah aplikasi lama (hasil export-legacy.js) menjadi baris tabel PostgreSQL.
// Fungsi murni (tanpa DB/jaringan) supaya bisa dites. Logika presensi = port dari legacy/index.html:
//   mergeAttendanceArrays()      — penggabungan cloud + lokal, ID impor Google Sheet ("-gs-") kalah
//   sanitizeAttendanceDatabase() — tanggal WIB dari jam masuk, aturan Miss Scan, sinkron nama/NIK dari master,
//                                  dedup 1 record per karyawan per hari, gabung shift malam lintas hari
// =====================================================================================================

export const MAX_SHIFT_MS = 18 * 60 * 60 * 1000;
const HOUR = 3600 * 1000;
const DEFAULT_PASSWORDS = new Set(['medika123', 'adminmbi123', 'adminmai123']);
const ROLES = new Set(['superadmin', 'admin', 'manager', 'supervisor', 'coordinator', 'scanner', 'staff']);

// ---- helper umum (port) --------------------------------------------------------------------------------
export const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));

/** getLocalDateString(): tanggal kalender WIB (YYYY-MM-DD). */
export function wibDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

/** parseSafeTimeMs(): ISO, angka, atau "HH:MM[:SS]" / "HH.MM" (dianggap WIB pada tanggal dateVal). */
export function parseSafeTimeMs(timeVal, dateVal) {
  if (!timeVal || timeVal === '-' || timeVal === '') return null;
  if (typeof timeVal === 'number') return Number.isNaN(timeVal) ? null : timeVal;
  if (typeof timeVal !== 'string') return null;
  const t0 = timeVal.trim();
  if (t0.includes('T') && (t0.endsWith('Z') || t0.includes('+') || t0.includes('-'))) {
    const t = new Date(t0).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const hm = t0.replace(/\./g, ':');
  if (/^\d{1,2}:\d{1,2}(:\d{1,2})?$/.test(hm)) {
    const [h, m, s = '00'] = hm.split(':');
    const t = new Date(`${dateVal || '2026-01-01'}T${h.padStart(2, '0')}:${m.padStart(2, '0')}:${s.padStart(2, '0')}+07:00`).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const t = new Date(t0).getTime();
  return Number.isNaN(t) ? null : t;
}

const toIso = (v, dateVal) => {
  const ms = parseSafeTimeMs(v, dateVal);
  return ms === null ? null : new Date(ms).toISOString();
};
const validDate = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime()) ? v : null);

/** hasValidCheckOut() */
export function hasValidCheckOut(rec) {
  if (!rec || !rec.checkOutTime) return false;
  const s = String(rec.checkOutTime).trim().toLowerCase();
  if (!s || s === '-' || s.includes('miss') || s.includes('sedang')) return false;
  const t = parseSafeTimeMs(rec.checkOutTime, rec.date);
  return t !== null && t > 0;
}

const stripMissScan = (notes) => {
  let n = String(notes || '').replace(/Miss Scan/gi, '').replace(/\(\s*\)/g, '').replace(/\|\s*\|/g, '|').trim();
  if (n === '|' || n === '-') n = '';
  return n;
};

/** cleanStaleMissScanFlags() */
export function cleanStaleMissScanFlags(rec) {
  if (!hasValidCheckOut(rec)) return false;
  let changed = false;
  if (rec.notes && /miss\s*scan/i.test(rec.notes)) {
    rec.notes = rec.notes
      .replace(/\(?\s*miss\s*scan\s*\)?/gi, '')
      .replace(/\|\s*\|/g, '|')
      .replace(/^\s*[|-]+\s*|\s*[|-]+\s*$/g, '')
      .trim();
    changed = true;
  }
  if (rec.checkInStatus === 'miss_scan') {
    rec.checkInStatus = 'on_time';
    changed = true;
  }
  if (rec.checkOutStatus === 'miss_scan') {
    rec.checkOutStatus = 'normal';
    changed = true;
  }
  if (rec.status === 'Miss Scan' || rec.status === 'miss_scan') {
    rec.status = rec.checkInStatus || 'on_time';
    changed = true;
  }
  return changed;
}

/** isLikelyIdNotName() — versi ringkas: angka murni / pola NIK sistem tidak dianggap nama. */
export function isLikelyIdNotName(str) {
  if (!str || typeof str !== 'string') return false;
  const s = str.trim();
  if (!s || s === '-' || s === '--') return false;
  return /^\d+$/.test(s) || /^\d+[-._]\d+$/.test(s) || /^(MBI|MAI)\d{2}-\d+$/i.test(s) || /^(ADM|ABSEN|MGR|SPV)[-\w]*$/i.test(s);
}

const isGsId = (id) => typeof id === 'string' && id.includes('-gs-');
const timeOf = (r) => (r.checkInTime ? parseSafeTimeMs(r.checkInTime, r.date) ?? 0 : 0);

// ---- Presensi ------------------------------------------------------------------------------------------
/** Baris Supabase -> objek gaya aplikasi lama (pullAttendanceFromSupabase). */
export function attendanceFromSupabase(r) {
  return {
    ...(r.raw_data || {}),
    id: r.id,
    userId: r.user_id,
    userNik: r.user_nik,
    userName: r.user_name,
    dept: r.dept,
    warehouse: r.warehouse,
    date: r.date,
    checkInTime: r.check_in_time,
    checkOutTime: r.check_out_time,
    checkInStatus: r.check_in_status,
    notes: r.notes,
    outsource: r.outsource,
    updatedAt: r.updated_at,
    _createdAt: r.created_at,
    _source: 'supabase',
  };
}

/**
 * Normalisasi presensi SATU gudang. records = gabungan semua sumber (Supabase dulu, lalu Firestore/RTDB yang
 * ID-nya belum ada di Supabase). users = master karyawan gudang itu (bentuk aplikasi lama: id, nik, name, dept,
 * outsource). deletedIds = Set id tombstone (huruf kecil). now = waktu acuan aturan "sesi < 18 jam".
 * Mengembalikan { records, stats }.
 */
export function normalizeAttendance(records, { users = [], deletedIds = new Set(), now = Date.now() } = {}) {
  const stats = { input: records.length, tombstoned: 0, dateFixed: 0, autoCloseReset: 0, merged: 0, crossDayHealed: 0 };
  const byId = new Map(users.map((u) => [u.id, u]));
  const byNik = new Map(users.filter((u) => u.nik).map((u) => [u.nik.toUpperCase(), u]));
  const byName = new Map(users.filter((u) => u.name).map((u) => [cleanStr(u.name), u]));

  // 0. Tombstone + ID unik (id sama dari dua sumber: yang pertama = Supabase menang).
  //    Record Supabase TIDAK pernah dibuang oleh tombstone: aplikasi lama memanggil untrackDeletedAttendance()
  //    untuk setiap record cloud Supabase ("data resmi SSOT") sebelum menggabung.
  const seen = new Set();
  const list = [];
  for (const src of records) {
    if (!src) continue;
    const id = String(src.id || src._docId || '').trim();
    const tomb = src._source !== 'supabase'
      && id && (deletedIds.has(id.toLowerCase()) || (src._firestoreDocId && deletedIds.has(String(src._firestoreDocId).toLowerCase())));
    if (tomb) {
      stats.tombstoned++;
      continue;
    }
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    list.push({ ...src, id });
  }

  // 1. Normalisasi per record
  for (const a of list) {
    if (a.checkInTime) {
      const correct = wibDate(new Date(parseSafeTimeMs(a.checkInTime, a.date) ?? a.checkInTime));
      if (correct && a.date !== correct) {
        a.date = correct;
        stats.dateFixed++;
      }
    }
    if (a.notes && (a.notes.includes('Selesai Otomatis') || a.notes.includes('Auto-Close Miss Scan'))) {
      a.checkOutTime = null;
      a.notes = 'Miss Scan';
      stats.autoCloseReset++;
    }
    if (hasValidCheckOut(a)) cleanStaleMissScanFlags(a);
    if (!hasValidCheckOut(a) && a.checkInTime) {
      const inMs = parseSafeTimeMs(a.checkInTime, a.date);
      const elapsed = inMs ? now - inMs : 0;
      if (elapsed >= 0 && elapsed < MAX_SHIFT_MS) {
        if (a.notes && a.notes.includes('Miss Scan')) a.notes = stripMissScan(a.notes);
        if (a.checkInStatus === 'miss_scan') a.checkInStatus = 'on_time';
      }
    }
    let u = (a.userId && byId.get(a.userId)) || (a.userNik && byNik.get(String(a.userNik).toUpperCase())) || null;
    if (!u && a.userName && !isLikelyIdNotName(a.userName)) u = byName.get(cleanStr(a.userName)) || null;
    if (u) {
      a.userName = u.name;
      a.userNik = u.nik;
      a.userId = u.id;
      a.dept = u.dept;
      a.outsource = u.outsource || 'Internal';
    }
  }

  // 2. Dedup per karyawan per hari: jam masuk paling awal, jam pulang terakhir, catatan digabung
  const groups = new Map();
  for (const a of list) {
    const key = `${String(a.userNik || a.userId || a.userName || '').toUpperCase().trim()}__${a.date || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  const deduped = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      deduped.push(group[0]);
      continue;
    }
    stats.merged += group.length - 1;
    group.sort((x, y) => timeOf(x) - timeOf(y) || Number(isGsId(x.id)) - Number(isGsId(y.id)));
    const primary = { ...group[0] };
    if (isGsId(primary.id)) {
      const native = group.find((x) => x.id && !isGsId(x.id));
      if (native) primary.id = native.id; // mergeAttendanceArrays: pertahankan ID scanner asli
    }
    const outs = group.filter((x) => x.checkOutTime && x.checkOutTime !== '-' && x.checkOutTime !== '');
    if (outs.length) {
      outs.sort((x, y) => (parseSafeTimeMs(y.checkOutTime, y.date) ?? 0) - (parseSafeTimeMs(x.checkOutTime, x.date) ?? 0));
      primary.checkOutTime = outs[0].checkOutTime;
      if (primary.notes && primary.notes.includes('Miss Scan')) primary.notes = stripMissScan(primary.notes);
    } else {
      const last = group[group.length - 1];
      const diff = timeOf(last) - timeOf(primary);
      if (diff >= 3.5 * HOUR && diff <= 14 * HOUR) {
        primary.checkOutTime = last.checkInTime;
        if (primary.notes && primary.notes.includes('Miss Scan')) primary.notes = stripMissScan(primary.notes);
        if (primary.checkInStatus === 'miss_scan') primary.checkInStatus = 'on_time';
      }
    }
    const notes = [...new Set(group.map((x) => String(x.notes || '').trim()).filter(Boolean))].join(' | ');
    if (notes) primary.notes = notes;
    primary.correctedByAdmin = group.some((x) => x.correctedByAdmin);
    primary.manualInput = group.some((x) => x.manualInput);
    deduped.push(primary);
  }

  // 3. Shift malam lintas hari: dua tap masuk tanpa pulang, selisih 4-14 jam -> satu shift
  const perUser = new Map();
  for (const a of deduped) {
    const k = String(a.userNik || a.userId || a.userName || '').toUpperCase().trim();
    if (!perUser.has(k)) perUser.set(k, []);
    perUser.get(k).push(a);
  }
  const healed = [];
  for (const arr of perUser.values()) {
    arr.sort((x, y) => timeOf(x) - timeOf(y));
    const discarded = new Set();
    for (let i = 0; i < arr.length; i++) {
      const cur = arr[i];
      if (discarded.has(i)) continue;
      const next = arr[i + 1];
      if (next && cur.checkInTime && !cur.checkOutTime && next.checkInTime && !next.checkOutTime) {
        const diff = timeOf(next) - timeOf(cur);
        if (diff >= 4 * HOUR && diff <= 14 * HOUR) {
          cur.checkOutTime = next.checkInTime;
          discarded.add(i + 1);
          stats.crossDayHealed++;
        }
      }
      healed.push(cur);
    }
  }
  for (const a of healed) if (hasValidCheckOut(a)) cleanStaleMissScanFlags(a);
  stats.output = healed.length;
  return { records: healed, stats };
}

const ATT_KNOWN = new Set([
  'id', 'userId', 'userNik', 'userName', 'dept', 'warehouse', 'date', 'checkInTime', 'checkOutTime', 'checkInStatus',
  'notes', 'outsource', 'updatedAt', 'correctedByAdmin', 'manualInput',
  // internal / duplikat yang tidak perlu dibawa
  '_createdAt', '_source', '_docId', '_updateTime', '_firestoreDocId', 'migratedAt', 'nik', 'name', 'department',
]);

/** Objek presensi hasil normalisasi -> baris tabel attendance. */
export function attendanceRow(a, warehouse) {
  const extra = Object.fromEntries(Object.entries(a).filter(([k, v]) => !ATT_KNOWN.has(k) && v !== undefined && v !== null && v !== ''));
  const updated = toIso(a.updatedAt) ?? toIso(a._createdAt) ?? toIso(a.checkInTime) ?? new Date().toISOString();
  return {
    id: a.id,
    warehouse,
    user_id: a.userId || null,
    user_nik: String(a.userNik || '').toUpperCase().trim(),
    user_name: a.userName || '',
    dept: a.dept || '',
    outsource: a.outsource || 'Internal',
    date: a.date,
    check_in_time: toIso(a.checkInTime, a.date),
    check_out_time: hasValidCheckOut(a) ? toIso(a.checkOutTime, a.date) : null,
    check_in_status: a.checkInStatus || 'on_time',
    notes: a.notes || '',
    corrected_by_admin: !!a.correctedByAdmin,
    manual_input: !!a.manualInput,
    legacy_extra: extra,
    created_at: toIso(a._createdAt) ?? toIso(a.checkInTime, a.date) ?? updated,
    updated_at: updated,
  };
}

// ---- Karyawan ------------------------------------------------------------------------------------------
/**
 * Baris Supabase wfm_users -> { row, passwordPlan } . passwordPlan.plain = password yang di-hash (null = tanpa
 * password), passwordPlan.mustChange = wajib ganti saat login pertama (password bawaan/kosong).
 */
export function userFromSupabase(r, { inactiveNiks = new Set(), isAllowedToLogin, isAdmin } = {}) {
  const raw = r.raw_data || {};
  const nik = String(r.nik || raw.nik || '').toUpperCase().trim();
  const role = ROLES.has(String(r.role || '').toLowerCase()) ? String(r.role).toLowerCase() : 'staff';
  const permissions = raw.permissions && typeof raw.permissions === 'object'
    ? Object.fromEntries(Object.entries(raw.permissions).filter(([, v]) => typeof v === 'boolean'))
    : null;
  const row = {
    id: r.id,
    nik,
    name: String(r.name || raw.name || nik).trim(),
    warehouse: r.warehouse,
    role,
    dept: r.dept || raw.dept || 'Staff',
    outsource: r.outsource || raw.outsource || 'Internal',
    phone: r.phone || raw.phone || '',
    email: r.email || raw.email || '',
    join_date: validDate(raw.joinDate),
    status: r.status === 'inactive' || raw.isActive === false || inactiveNiks.has(nik) ? 'inactive' : 'active',
    barcode_value: raw.barcodeValue || nik,
    has_account: raw.hasAccount === true,
    permissions: permissions && Object.keys(permissions).length ? permissions : null,
    accessible_warehouses: Array.isArray(raw.accessibleWarehouses) ? raw.accessibleWarehouses.filter((w) => w === 'MBI' || w === 'MAI') : null,
    is_multi_warehouse: typeof raw.isMultiWarehouse === 'boolean' ? raw.isMultiWarehouse : null,
    created_at: toIso(raw.createdAt) ?? toIso(r.updated_at) ?? new Date().toISOString(),
    updated_at: toIso(r.updated_at) ?? new Date().toISOString(),
  };
  const SKIP = new Set(['id', 'nik', 'name', 'warehouse', 'role', 'dept', 'department', 'outsource', 'phone', 'email', 'joinDate', 'status',
    'isActive', 'barcodeValue', 'hasAccount', 'permissions', 'accessibleWarehouses', 'isMultiWarehouse', 'updatedAt', 'createdAt',
    'password', 'customPassword', 'custom_password', 'previousPasswords', 'oldPassword', 'isFirstLogin', 'isPasswordChanged',
    '_firestoreDocId', 'migratedAt']);
  row.legacy_extra = Object.fromEntries(Object.entries(raw).filter(([k, v]) => !SKIP.has(k) && v !== undefined && v !== null && v !== ''));

  // Password — aturan login lama: kosong = 'medika123' (admin: adminmbi123/adminmai123); admin dengan "brankas"
  // kustom (custom_password bukan bawaan) memakai password brankas itu. Universal password admin lama TIDAK dibawa.
  let plain = null;
  let mustChange = false;
  const stored = String(r.password || raw.password || '').trim();
  if (role === 'scanner') {
    plain = null; // scanner masuk 1-klik tanpa password (pengecualian owner)
  } else if (isAdmin(row)) {
    const vault = String(r.custom_password || raw.customPassword || '').trim();
    if (vault && !DEFAULT_PASSWORDS.has(vault.toLowerCase())) plain = vault;
    else if (stored && !DEFAULT_PASSWORDS.has(stored.toLowerCase())) plain = stored;
    else {
      plain = row.warehouse === 'MAI' ? 'adminmai123' : 'adminmbi123';
      mustChange = true;
    }
  } else if (isAllowedToLogin(row)) {
    plain = stored || 'medika123';
    mustChange = !stored || DEFAULT_PASSWORDS.has(stored.toLowerCase());
  } else if (stored && !DEFAULT_PASSWORDS.has(stored.toLowerCase())) {
    plain = stored; // staff dengan password sendiri (tetap tidak bisa login kecuali diberi izin modul)
  }
  return { row, passwordPlan: { plain, mustChange } };
}

// ---- Cuti & Lembur -------------------------------------------------------------------------------------
const APPROVAL = (raw) => ({
  spv_approved_by: raw.spvApprovedBy || null,
  spv_approved_at: toIso(raw.spvApprovedAt),
  mgr_approved_by: raw.mgrApprovedBy || null,
  mgr_approved_at: toIso(raw.mgrApprovedAt),
  approved_by: raw.approvedBy || null,
  approved_at: toIso(raw.approvedAt),
  rejected_by: raw.rejectedBy || null,
  rejected_at: toIso(raw.rejectedAt),
});
const APPROVAL_KEYS = ['spvApprovedBy', 'spvApprovedAt', 'mgrApprovedBy', 'mgrApprovedAt', 'approvedBy', 'approvedAt', 'rejectedBy', 'rejectedAt'];
const extraOf = (raw, known) =>
  Object.fromEntries(Object.entries(raw).filter(([k, v]) => !known.has(k) && !k.startsWith('_') && v !== undefined && v !== null && v !== ''));

export function leaveFromSupabase(r) {
  const raw = r.raw_data || {};
  const start = validDate(r.start_date || raw.startDate);
  const known = new Set(['id', 'warehouse', 'userId', 'userNik', 'userName', 'outsource', 'type', 'startDate', 'endDate', 'reason', 'status',
    'updatedAt', 'createdAt', ...APPROVAL_KEYS]);
  return {
    id: r.id,
    warehouse: r.warehouse,
    user_id: raw.userId || null,
    user_nik: String(r.user_nik || raw.userNik || '').toUpperCase().trim(),
    user_name: r.user_name || raw.userName || '',
    outsource: raw.outsource || null,
    type: String(r.type || raw.type || 'cuti').toLowerCase(),
    start_date: start,
    end_date: validDate(r.end_date || raw.endDate) || start,
    reason: r.reason || raw.reason || '',
    status: r.status || raw.status || 'pending',
    ...APPROVAL(raw),
    legacy_extra: extraOf(raw, known),
    created_at: toIso(raw.createdAt) ?? toIso(r.updated_at) ?? new Date().toISOString(),
    updated_at: toIso(r.updated_at) ?? new Date().toISOString(),
  };
}

export function overtimeFromSupabase(r) {
  const raw = r.raw_data || {};
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const known = new Set(['id', 'warehouse', 'userId', 'userNik', 'userName', 'dept', 'outsource', 'date', 'dayType', 'startTime', 'endTime',
    'totalHours', 'effectiveHours', 'durationHours', 'nominal', 'reason', 'status', 'updatedAt', 'createdAt', ...APPROVAL_KEYS]);
  return {
    id: r.id,
    warehouse: r.warehouse,
    user_id: raw.userId || null,
    user_nik: String(r.user_nik || raw.userNik || '').toUpperCase().trim(),
    user_name: raw.userName || '',
    dept: raw.dept || '',
    outsource: raw.outsource || null,
    date: validDate(r.date || raw.date),
    day_type: raw.dayType || 'hari_kerja',
    start_time: raw.startTime || null,
    end_time: raw.endTime || null,
    total_hours: num(raw.totalHours ?? raw.durationHours),
    effective_hours: num(raw.effectiveHours ?? r.hours),
    nominal: Math.round(num(raw.nominal)),
    reason: raw.reason || '',
    status: r.status || raw.status || 'pending',
    ...APPROVAL(raw),
    legacy_extra: extraOf(raw, known),
    created_at: toIso(raw.createdAt) ?? toIso(r.updated_at) ?? new Date().toISOString(),
    updated_at: toIso(r.updated_at) ?? new Date().toISOString(),
  };
}
