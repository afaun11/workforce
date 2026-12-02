// Ekspor data untuk "Download Excel 3-Sheet" (Admin/Manager) dan "Ekspor Cadangan Database" (Admin, unduh saja).
// Port compileBackupPayload() / exportFullDatabaseJSON() kode live 1 Des 2026 — tanpa Google Sheets, tanpa impor.
// Data diambil langsung dari PostgreSQL per gudang yang boleh dibuka; password_hash & sesi TIDAK pernah ikut.
import { getDb } from './config.js';
import { HttpError } from './http.js';
import { allowedWarehouses } from './permissions.js';
import { publicAttendance } from './attendance.js';
import { listLeaves, listOvertime } from './requests.js';
import { requestWarehouse } from './auth.js';

/** scope = CURRENT (gudang aktif) | ALL (semua gudang yang diizinkan) | MBI | MAI -> daftar gudang. */
export function backupWarehouses(req, scope) {
  const s = String(scope ?? 'CURRENT').toUpperCase().trim();
  if (s === 'CURRENT' || s === '') return [requestWarehouse(req)];
  if (s === 'ALL') return allowedWarehouses(req.rawUser);
  if (s === 'MBI' || s === 'MAI') return [requestWarehouse(req, s)];
  throw new HttpError(400, 'Pilihan gudang tidak valid');
}

/** Data mentah 3 sheet (RECORD ABSEN, REKAP PENGAJUAN, REKAP LEMBUR); baris tabel disusun di browser. */
export async function rekapData(warehouses) {
  const db = getDb();
  const now = Date.now();
  const out = [];
  for (const wh of warehouses) {
    const [users, att, lv, ot] = await Promise.all([
      db('users').where({ warehouse: wh }).select('id', 'nik', 'name', 'dept'),
      db('attendance').where({ warehouse: wh }).orderBy([{ column: 'date', order: 'desc' }, { column: 'check_in_time', order: 'desc' }]),
      listLeaves(wh, { withEmployees: false }),
      listOvertime(wh, { withEmployees: false }),
    ]);
    out.push({
      warehouse: wh,
      employees: users.map((u) => ({ id: u.id, nik: u.nik, name: u.name, dept: u.dept || '' })),
      attendance: att.map((r) => publicAttendance(r, now)),
      leaves: lv.leaves,
      overtime: ot.overtime,
    });
  }
  return out;
}

const USER_SECRET_COLUMNS = new Set(['password_hash']);

/** Cadangan lengkap per gudang (baris tabel apa adanya, kecuali password_hash). Sesi & app_settings tidak ikut. */
export async function fullBackup(warehouses) {
  const db = getDb();
  const data = {};
  for (const wh of warehouses) {
    const [warehouse, users, attendance, leaves, overtime] = await Promise.all([
      db('warehouses').where({ code: wh }).first(),
      db('users').where({ warehouse: wh }).orderBy('nik'),
      db('attendance').where({ warehouse: wh }).orderBy([{ column: 'date', order: 'asc' }, { column: 'id', order: 'asc' }]),
      db('leaves').where({ warehouse: wh }).orderBy('id'),
      db('overtime').where({ warehouse: wh }).orderBy('id'),
    ]);
    data[wh] = {
      warehouse: warehouse ?? null,
      users: users.map((u) => Object.fromEntries(Object.entries(u).filter(([k]) => !USER_SECRET_COLUMNS.has(k)))),
      attendance,
      leaves,
      overtime,
    };
  }
  return data;
}
