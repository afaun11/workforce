// Rekap Matriks — port getMatrixEmployees(), buildEmployeeIdentityIndex(), resolveRecordOwner(), matrixKeyForUser(),
// buildMatrixAttendanceSet(), buildMatrixLeaveMap(), normalizeOSName(), getDatesInRange() dari legacy/index.html.
import { cleanStr } from './attendanceInfo.js';
import { isLikelyIdNotName } from './employeeExcel.js';

export const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const wibDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

/** Daftar tanggal (UTC tengah hari, aman dari zona waktu): { key: 'YYYY-MM-DD', day, dayName, month }. */
export function datesInRange(start, end) {
  let [a, b] = [start, end];
  if (a > b) [a, b] = [b, a];
  const out = [];
  for (let t = Date.parse(`${a}T12:00:00Z`), stop = Date.parse(`${b}T12:00:00Z`); t <= stop; t += 864e5) {
    const d = new Date(t);
    out.push({ key: d.toISOString().slice(0, 10), day: d.getUTCDate(), dayName: DAY_NAMES[d.getUTCDay()], month: d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }) });
  }
  return out;
}
export function monthGroups(dates) {
  const groups = [];
  for (const d of dates) {
    let g = groups.find((x) => x.name === d.month);
    if (!g) { g = { name: d.month, dates: [] }; groups.push(g); }
    g.dates.push(d);
  }
  return groups;
}

export function normalizeOSName(os) {
  if (!os || typeof os !== 'string') return 'Internal';
  const c = cleanStr(os);
  if (!c || ['internal', 'medika', 'nonos', 'null', 'undefined'].includes(c)) return 'Internal';
  if (c.includes('adp')) return 'ADP';
  if (c.includes('staffinc') || c.includes('staffing')) return 'Staffinc';
  return 'Internal';
}
export const isMatchOS = (userOS, selected) => !selected || selected === 'ALL' || normalizeOSName(userOS).toLowerCase() === normalizeOSName(selected).toLowerCase();

function isMatrixEligible(u) {
  if (!u || u.system || !(u.name || '').trim() || u.status === 'inactive') return false;
  const role = (u.role || '').toLowerCase().trim(); const nik = (u.nik || '').toUpperCase().trim(); const dept = (u.dept || '').toLowerCase().trim();
  if (['admin', 'scanner', 'manager'].includes(role)) return false;
  if (nik.startsWith('ADM') || nik.startsWith('ABSEN') || nik === 'MGR001') return false;
  if (['administrator', 'presensi', 'management'].includes(dept)) return false;
  return true;
}

export function identityIndex(users) {
  const byId = new Map(); const byNik = new Map(); const byName = new Map();
  for (const u of users) {
    if (u.id) byId.set(String(u.id).trim(), u);
    if (u.nik) byNik.set(String(u.nik).trim().toUpperCase(), u);
    if (u.name && !isLikelyIdNotName(u.name)) { const k = cleanStr(u.name); if (!byName.has(k)) byName.set(k, u); }
  }
  return { byId, byNik, byName };
}
function resolveOwner(rec, idx) {
  const rid = rec.userId ? String(rec.userId).trim() : '';
  if (rid && idx.byId.has(rid)) return idx.byId.get(rid);
  const rnik = rec.userNik ? String(rec.userNik).trim().toUpperCase() : '';
  if (rnik && idx.byNik.has(rnik)) return idx.byNik.get(rnik);
  const rname = rec.userName ? cleanStr(rec.userName) : '';
  if (rname && !isLikelyIdNotName(rec.userName) && idx.byName.has(rname)) return idx.byName.get(rname);
  return null;
}
export const matrixKey = (u) => (u.id && String(u.id).startsWith('ORPH:') ? String(u.id) : (u.nik ? String(u.nik).toUpperCase().trim() : '') || cleanStr(u.name) || String(u.id || ''));
const orphanKey = (rec) => `ORPH:${(rec.userNik ? String(rec.userNik).toUpperCase().trim() : '') || cleanStr(rec.userName || '')}`;

/** getMatrixEmployees(): karyawan aktif + "yatim" (presensi tanpa data karyawan), urut NIK. */
export function matrixEmployees(users, attendance) {
  const map = new Map();
  for (const u of users) {
    if (!isMatrixEligible(u)) continue;
    const key = (u.nik ? u.nik.toUpperCase().trim() : '') || cleanStr(u.name) || u.id;
    if (key) map.set(key, { id: u.id, nik: u.nik || '', name: u.name || '', dept: u.dept || 'Staff', outsource: normalizeOSName(u.outsource || 'Internal') });
  }
  const idx = identityIndex(users);
  for (const a of attendance) {
    const nik = a.userNik ? a.userNik.toUpperCase().trim() : '';
    const name = (a.userName || '').trim();
    const cn = cleanStr(name);
    const os = (a.outsource || '').trim();
    if (!name && !nik) continue;
    if (nik.startsWith('ADM') || nik.startsWith('ABSEN') || nik === 'MGR001') continue;
    if (['admingudangmbi', 'admingudangmai', 'scannerpresensigudang', 'eko'].includes(cn)) continue;
    const owner = resolveOwner(a, idx);
    if (owner) {
      const m = map.get(matrixKey(owner));
      if (m && (!m.outsource || m.outsource === 'Internal') && os && os !== '-' && os !== 'Internal') m.outsource = normalizeOSName(os);
      continue;
    }
    const ok = orphanKey(a);
    if (!map.has(ok)) map.set(ok, { id: ok, nik: a.userNik || '', name: a.userName || `Karyawan (${a.userNik || '-'})`, dept: a.dept || 'Warehouse Staff', outsource: normalizeOSName(os || 'Internal') });
  }
  return [...map.values()].sort((a, b) => (a.nik || a.id || '').toUpperCase().trim().localeCompare((b.nik || b.id || '').toUpperCase().trim(), undefined, { numeric: true, sensitivity: 'base' }));
}

/** Set "KEY__YYYY-MM-DD" hadir & Map "KEY__tgl" -> jenis cuti. */
export function matrixMarks(users, attendance, leaves) {
  const idx = identityIndex(users);
  const att = new Set();
  for (const a of attendance) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : (a.checkInTime ? wibDay(a.checkInTime) : '');
    if (!day) continue;
    const o = resolveOwner(a, idx);
    att.add(`${o ? matrixKey(o) : orphanKey(a)}__${day}`);
  }
  const leave = new Map();
  for (const l of leaves) {
    if (l.status !== 'approved' || !l.startDate || !l.endDate) continue;
    const o = resolveOwner(l, idx);
    const key = o ? matrixKey(o) : orphanKey(l);
    for (const d of datesInRange(l.startDate, l.endDate)) leave.set(`${key}__${d.key}`, l.type);
  }
  return { att, leave };
}

/** Kode sel: '1' hadir, 'S' sakit, '' izin, 'AL' cuti, '-' libur. */
export function cellCode(marks, user, dayKey) {
  const k = `${matrixKey(user)}__${dayKey}`;
  if (marks.att.has(k)) return '1';
  const t = marks.leave.get(k);
  if (t === 'sakit') return 'S';
  if (t === 'izin') return '';
  if (t) return 'AL';
  return '-';
}
