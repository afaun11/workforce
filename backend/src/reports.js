// Dashboard & laporan (tahap 6). Ringkasan dashboard = port refreshAllDashboardData() dari legacy/index.html.
import { getDb } from './config.js';
import { isManagementSystemAccount } from './permissions.js';
import crypto from 'node:crypto';
import { HttpError, ValidationError } from './http.js';
import { publicAttendance, stripMissScan, wibDate } from './attendance.js';

/** Angka kartu dashboard: karyawan reguler, hadir hari ini, sakit/cuti disetujui aktif hari ini, antrean pending. */
export async function dashboardSummary(warehouse, now = new Date()) {
  const db = getDb();
  const today = wibDate(now);
  const users = await db('users').where({ warehouse }).select('nik', 'role', 'name', 'status');
  const [{ n: todayAttendance }] = await db('attendance').where({ warehouse, date: today }).count({ n: '*' });
  const [{ n: todayLeaves }] = await db('leaves').where({ warehouse, status: 'approved' })
    .andWhere('start_date', '<=', today).andWhere('end_date', '>=', today).count({ n: '*' });
  const leaveRows = await db('leaves').where({ warehouse }).whereIn('status', ['pending', 'pending_manager'])
    .select('type', 'status').count({ n: '*' }).groupBy('type', 'status');
  const otRows = await db('overtime').where({ warehouse }).whereIn('status', ['pending', 'pending_manager'])
    .select('status').count({ n: '*' }).groupBy('status');
  const pending = { cuti: { pending: 0, pending_manager: 0 }, sakit: { pending: 0, pending_manager: 0 }, overtime: { pending: 0, pending_manager: 0 } };
  for (const r of leaveRows) if (pending[r.type]) pending[r.type][r.status] = Number(r.n);
  for (const r of otRows) pending.overtime[r.status] = Number(r.n);
  return {
    today,
    totalEmployees: users.filter((u) => !isManagementSystemAccount(u)).length,
    todayAttendance: Number(todayAttendance),
    todayLeaves: Number(todayLeaves),
    pending,
  };
}

// ---------------------------------------------------------------- Record Absen (tab Laporan)

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
function optDate(v, label) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (!DATE_RE.test(s) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) throw new ValidationError(`${label} tidak valid.`);
  return s;
}
const reqDate = (v, label) => { const s = optDate(v, label); if (!s) throw new ValidationError(`${label} wajib diisi.`); return s; };

/** Karyawan (semua status) untuk menampilkan nama/NIK/outsource/departemen terkini di laporan. */
export async function reportEmployees(warehouse) {
  const rows = await getDb()('users').where({ warehouse }).select('id', 'nik', 'name', 'dept', 'outsource', 'status', 'role', 'join_date');
  return rows.map((u) => ({ id: u.id, nik: u.nik, name: u.name, dept: u.dept || '', outsource: u.outsource || 'Internal', status: u.status, role: u.role, joinDate: u.join_date, system: isManagementSystemAccount(u) }));
}

/** renderRecordsTable(): filter tanggal legacy = tanggal presensi ATAU tanggal jam masuk (WIB) dalam rentang. */
export async function listAttendanceRecords(warehouse, query) {
  let start = optDate(query.start, 'Dari Tanggal');
  let end = optDate(query.end, 'Sampai Tanggal');
  if (start && end && start > end) [start, end] = [end, start]; // legacy: tukar otomatis
  const q = getDb()('attendance').where({ warehouse });
  if (start) q.andWhere((w) => w.where('date', '>=', start).orWhereRaw("(check_in_time AT TIME ZONE 'Asia/Jakarta')::date >= ?::date", [start]));
  if (end) q.andWhere((w) => w.where('date', '<=', end).orWhereRaw("(check_in_time AT TIME ZONE 'Asia/Jakarta')::date <= ?::date", [end]));
  const rows = await q.select('*');
  const now = Date.now();
  return { start, end, records: rows.map((r) => publicAttendance(r, now)) };
}

/** Jam WIB (HH:MM[:SS]) pada tanggal -> ISO; lintas hari = esok hari (handleSaveManualAttendance). */
function wibIso(date, time, nextDay = false) {
  let d = date;
  if (nextDay) {
    const x = new Date(`${date}T12:00:00Z`);
    x.setUTCDate(x.getUTCDate() + 1);
    d = x.toISOString().slice(0, 10);
  }
  const t = time.length === 5 ? `${time}:00` : time;
  return new Date(`${d}T${t}+07:00`).toISOString();
}

export function parseAttendanceForm(b, { manual }) {
  const date = reqDate(b?.date, 'Tanggal Presensi');
  const inTime = String(b?.inTime ?? '').trim();
  const outTime = String(b?.outTime ?? '').trim();
  if (!TIME_RE.test(inTime)) throw new ValidationError(manual ? 'Harap lengkapi Karyawan, Tanggal, dan Jam Masuk!' : 'Harap lengkapi Tanggal dan Jam Masuk!');
  if (outTime && !TIME_RE.test(outTime)) throw new ValidationError('Jam Pulang tidak valid.');
  const inStatus = b?.inStatus === 'late' ? 'late' : 'on_time';
  const crossDay = b?.crossDay === 'yes';
  const notes = String(b?.notes ?? '').trim().slice(0, 300);
  const checkIn = wibIso(date, inTime);
  const checkOut = outTime ? wibIso(date, outTime, crossDay) : null;
  if (checkOut && checkOut <= checkIn) throw new ValidationError('Jam Pulang harus setelah Jam Masuk (pilih "Shift Lintas Hari" untuk shift malam).');
  const out = { date, checkIn, checkOut, inStatus, notes };
  if (manual) {
    out.nik = String(b?.nik ?? '').trim().toUpperCase().slice(0, 50);
    if (!out.nik) throw new ValidationError('Harap lengkapi Karyawan, Tanggal, dan Jam Masuk!');
  }
  return out;
}

const dupDay = (err) => err?.code === '23505';
const DUP_MSG = 'Presensi karyawan ini pada tanggal tersebut sudah ada. Gunakan tombol "Koreksi" pada record yang ada.';

/** handleSaveManualAttendance(): karyawan reguler gudang target; satu baris per karyawan per hari. */
export async function addManualAttendance(warehouse, f, actorName) {
  const db = getDb();
  const emp = (await db('users').where({ warehouse }).whereRaw('upper(nik) = ?', [f.nik]).select('*')).find((u) => !['admin', 'manager', 'superadmin'].includes(String(u.role || '').toLowerCase()));
  if (!emp) throw new ValidationError(`Karyawan tidak ditemukan di Gudang ${warehouse}.`);
  const row = {
    id: `att-${warehouse.toLowerCase()}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    warehouse, user_id: emp.id, user_nik: emp.nik.toUpperCase(), user_name: emp.name, dept: emp.dept || 'Warehouse Staff', outsource: emp.outsource || 'Internal',
    date: f.date, check_in_time: f.checkIn, check_out_time: f.checkOut, check_in_status: f.inStatus,
    notes: f.checkOut ? stripMissScan(f.notes || 'Input Manual Admin') || 'Input Manual Admin' : f.notes || 'Input Manual Admin',
    manual_input: true, legacy_extra: JSON.stringify({ created_by: actorName }),
  };
  try {
    await db('attendance').insert(row);
  } catch (err) {
    if (dupDay(err)) throw new HttpError(409, DUP_MSG);
    throw err;
  }
  return { id: row.id, userName: emp.name };
}

/** handleSaveEditAttendance(): koreksi tanggal/jam/status/catatan; ditandai corrected_by_admin. */
export async function editAttendance(warehouses, id, f) {
  const db = getDb();
  const cur = await db('attendance').where({ id }).first();
  if (!cur || !warehouses.includes(cur.warehouse)) throw new HttpError(404, 'Data presensi tidak ditemukan untuk diperbarui.');
  const notes = f.notes || 'Koreksi Admin';
  try {
    await db('attendance').where({ id }).update({
      date: f.date, check_in_time: f.checkIn, check_out_time: f.checkOut, check_in_status: f.inStatus,
      notes: f.checkOut ? stripMissScan(notes) || 'Koreksi Admin' : notes, corrected_by_admin: true, updated_at: new Date().toISOString(),
    });
  } catch (err) {
    if (dupDay(err)) throw new HttpError(409, DUP_MSG);
    throw err;
  }
  return { warehouse: cur.warehouse };
}

/** deleteSelectedRecords / deleteSingleAttendanceRecord — hanya gudang yang boleh diakses. */
export async function deleteAttendance(warehouses, ids) {
  if (!Array.isArray(ids) || ids.length === 0) throw new ValidationError('Pilih minimal 1 catatan presensi dengan mencentang kotak di tabel.');
  if (ids.length > 5000) throw new ValidationError('Terlalu banyak data dipilih.');
  const clean = [...new Set(ids.map((x) => String(x ?? '').slice(0, 120)).filter(Boolean))];
  return getDb()('attendance').whereIn('id', clean).whereIn('warehouse', warehouses).del();
}

// ---------------------------------------------------------------- Rekap Matriks
/** Data renderMatrixTable(): presensi dalam rentang (tanggal / jam masuk WIB) + cuti/sakit disetujui yang beririsan. */
export async function matrixData(warehouse, query) {
  let start = optDate(query.start, 'Dari Tanggal');
  let end = optDate(query.end, 'Sampai Tanggal');
  if (!start || !end) throw new ValidationError('Silakan tentukan rentang tanggal matriks terlebih dahulu.');
  if (start > end) [start, end] = [end, start];
  if ((Date.parse(end) - Date.parse(start)) / 864e5 > 400) throw new ValidationError('Rentang tanggal maksimal 400 hari.');
  const { records } = await listAttendanceRecords(warehouse, { start, end });
  const leaves = await getDb()('leaves').where({ warehouse, status: 'approved' })
    .andWhere('start_date', '<=', end).andWhere('end_date', '>=', start)
    .select('id', 'user_id', 'user_nik', 'user_name', 'type', 'start_date', 'end_date');
  return {
    start, end,
    attendance: records.map((a) => ({ id: a.id, userId: a.userId, userNik: a.userNik, userName: a.userName, outsource: a.outsource, dept: a.dept, date: a.date, checkInTime: a.checkInTime })),
    leaves: leaves.map((l) => ({ id: l.id, userId: l.user_id, userNik: l.user_nik, userName: l.user_name, type: l.type, startDate: l.start_date, endDate: l.end_date, status: 'approved' })),
  };
}
