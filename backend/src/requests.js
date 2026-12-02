// Pengajuan Sakit/Cuti & Lembur (tahap 5) — port handleLeaveSubmit / updateLeaveStatus / calculateOvertimeNominal /
// handleBatchOvertimeSubmit / updateOvertimeStatusAndLock dari legacy/index.html. Alur 2 tahap:
// pending (Menunggu SPV) -> pending_manager (Menunggu Manager) -> approved; Manager boleh "Setujui Langsung".
// Semua aturan dijalankan di SERVER; nama penyetuju diambil dari sesi, bukan dari client.
import crypto from 'node:crypto';
import { getDb } from './config.js';
import { HttpError, ValidationError } from './http.js';
import { hasPermission, isAdmin, isManagementSystemAccount } from './permissions.js';

const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));
const iso = (v) => (v ? new Date(v).toISOString() : null);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PENDING = ['pending', 'pending_manager'];

function validDate(v, label) {
  const s = String(v ?? '').trim();
  if (!DATE_RE.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`)) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) {
    throw new ValidationError(`${label} tidak valid.`);
  }
  return s;
}
function text(v, label, max, { required = true } = {}) {
  const s = String(v ?? '').trim();
  if (required && !s) throw new ValidationError(`${label} wajib diisi.`);
  if (s.length > max) throw new ValidationError(`${label} maksimal ${max} karakter.`);
  return s;
}

/** Karyawan reguler aktif gudang (dropdown cuti / grid lembur): field minimum, urut NIK. */
async function activeEmployees(db, warehouse) {
  const rows = await db('users').where({ warehouse }).select('id', 'nik', 'name', 'dept', 'outsource', 'status', 'role');
  return rows
    .filter((u) => !isManagementSystemAccount(u) && u.status !== 'inactive')
    .sort((a, b) => String(a.nik).localeCompare(String(b.nik), undefined, { numeric: true, sensitivity: 'base' }))
    .map((u) => ({ id: u.id, nik: u.nik, name: u.name, dept: u.dept || '', outsource: u.outsource || 'Internal' }));
}

/** Kolom "Outsourcing": data karyawan terkini (cocok NIK atau nama), cadangan = nilai di pengajuan. */
async function outsourceResolver(db, warehouse) {
  const users = await db('users').where({ warehouse }).select('nik', 'name', 'outsource', 'dept');
  return (row) => {
    const emp = users.find((u) => (u.nik && u.nik.toUpperCase() === String(row.user_nik || '').toUpperCase()) || cleanStr(u.name) === cleanStr(row.user_name));
    return { outsource: emp ? emp.outsource || 'Internal' : row.outsource || 'Internal', empDept: emp ? emp.dept : null };
  };
}

const approvalFields = (r) => ({
  spvApprovedBy: r.spv_approved_by, spvApprovedAt: iso(r.spv_approved_at),
  mgrApprovedBy: r.mgr_approved_by, mgrApprovedAt: iso(r.mgr_approved_at),
  approvedBy: r.approved_by, approvedAt: iso(r.approved_at),
  rejectedBy: r.rejected_by, rejectedAt: iso(r.rejected_at),
  createdAt: iso(r.created_at),
});
const leaveDto = (r, res) => ({
  id: r.id, userNik: r.user_nik, userName: r.user_name, outsource: res(r).outsource, type: r.type,
  startDate: r.start_date, endDate: r.end_date, reason: r.reason, status: r.status, ...approvalFields(r),
});
const overtimeDto = (r, res) => {
  const x = res(r);
  return {
    id: r.id, userNik: r.user_nik, userName: r.user_name, outsource: x.outsource, dept: r.dept || x.empDept || '-',
    date: r.date, dayType: r.day_type, startTime: r.start_time, endTime: r.end_time,
    totalHours: Number(r.total_hours), effectiveHours: Number(r.effective_hours), nominal: Number(r.nominal) || 0,
    reason: r.reason, status: r.status, ...approvalFields(r),
  };
};

// ---------------------------------------------------------------- Sakit / Cuti
export async function listLeaves(warehouse, { withEmployees }) {
  const db = getDb();
  const rows = await db('leaves').where({ warehouse }).orderBy([{ column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }]);
  const res = await outsourceResolver(db, warehouse);
  return { leaves: rows.map((r) => leaveDto(r, res)), employees: withEmployees ? await activeEmployees(db, warehouse) : [] };
}

export function parseLeaveBody(b) {
  const type = String(b?.type ?? '');
  if (!['sakit', 'cuti'].includes(type)) throw new ValidationError('Jenis ketidakhadiran tidak valid.');
  const startDate = validDate(b?.startDate, 'Dari Tanggal');
  const endDate = validDate(b?.endDate, 'Sampai Tanggal');
  if (endDate < startDate) throw new ValidationError('Sampai Tanggal tidak boleh sebelum Dari Tanggal.');
  return { nik: text(b?.nik, 'Nama Karyawan', 50), type, startDate, endDate, reason: text(b?.reason, 'Alasan / Keterangan', 500) };
}

export async function createLeave(warehouse, input) {
  const db = getDb();
  const emp = (await activeEmployees(db, warehouse)).find((u) => u.nik.toUpperCase() === input.nik.toUpperCase());
  if (!emp) throw new ValidationError(`Karyawan tidak ditemukan di Gudang ${warehouse}.`);
  const row = {
    id: `lv-${warehouse.toLowerCase()}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    warehouse, user_id: emp.id, user_nik: emp.nik, user_name: emp.name, outsource: emp.outsource,
    type: input.type, start_date: input.startDate, end_date: input.endDate, reason: input.reason, status: 'pending',
  };
  await db('leaves').insert(row);
  return row.id;
}

// ---------------------------------------------------------------- Lembur
/** calculateOvertimeNominal(): Hari Kerja >= 5 jam total -> potong 1 jam istirahat, 4 jam = Rp 125.000 (pro-rata);
 *  Hari Libur = flat Rp 120.000. Jam selesai < jam mulai = lewat tengah malam. */
export function calculateOvertime(dayType, startTime, endTime) {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  const totalHours = Math.round((diff / 60) * 10) / 10;
  let effectiveHours = totalHours;
  let nominal;
  if (dayType === 'hari_kerja') {
    if (totalHours >= 5) effectiveHours = totalHours - 1;
    nominal = effectiveHours === 4 ? 125000 : Math.round(effectiveHours * (125000 / 4));
  } else {
    nominal = 120000;
  }
  return { totalHours, effectiveHours, nominal, dayType };
}

export async function listOvertime(warehouse, { withEmployees }) {
  const db = getDb();
  const rows = await db('overtime').where({ warehouse }).orderBy([{ column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }]);
  const res = await outsourceResolver(db, warehouse);
  return { overtime: rows.map((r) => overtimeDto(r, res)), employees: withEmployees ? await activeEmployees(db, warehouse) : [] };
}

export function parseOvertimeBody(b) {
  const dayType = String(b?.dayType ?? '');
  if (!['hari_kerja', 'hari_libur'].includes(dayType)) throw new ValidationError('Kategori hari tidak valid.');
  const startTime = String(b?.startTime ?? '');
  const endTime = String(b?.endTime ?? '');
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) throw new ValidationError('Jam lembur tidak valid.');
  const niks = Array.isArray(b?.niks) ? [...new Set(b.niks.map((n) => String(n ?? '').trim().toUpperCase()).filter(Boolean))] : [];
  if (niks.length === 0) throw new ValidationError('Silakan pilih minimal 1 karyawan untuk diajukan lembur!');
  if (niks.length > 1000 || niks.some((n) => n.length > 50)) throw new ValidationError('Daftar karyawan tidak valid.');
  return { date: validDate(b?.date, 'Tanggal Lembur'), dayType, startTime, endTime, reason: text(b?.reason, 'Alasan lembur', 200), niks };
}

export async function createOvertimeBatch(warehouse, input) {
  const db = getDb();
  const byNik = new Map((await activeEmployees(db, warehouse)).map((u) => [u.nik.toUpperCase(), u]));
  const emps = input.niks.map((n) => byNik.get(n)).filter(Boolean);
  if (emps.length === 0) throw new ValidationError(`Karyawan tidak ditemukan di Gudang ${warehouse}.`);
  const calc = calculateOvertime(input.dayType, input.startTime, input.endTime);
  const stamp = Date.now();
  const rows = emps.map((emp, i) => ({
    id: `ot-${warehouse.toLowerCase()}-${stamp}-${i}`,
    warehouse, user_id: emp.id, user_nik: emp.nik, user_name: emp.name, dept: emp.dept, outsource: emp.outsource,
    date: input.date, day_type: calc.dayType, start_time: input.startTime, end_time: input.endTime,
    total_hours: calc.totalHours, effective_hours: calc.effectiveHours, nominal: calc.nominal, reason: input.reason, status: 'pending',
  }));
  await db.transaction((trx) => trx.batchInsert('overtime', rows, 200));
  return { count: rows.length, nominal: calc.nominal, total: calc.nominal * rows.length };
}

// ---------------------------------------------------------------- Persetujuan (dua modul, aturan sama)
const KIND = {
  leave: {
    table: 'leaves', spv: 'perm_approve_leave_spv', mgr: 'perm_approve_leave_mgr',
    noAuthority: 'Akses Ditolak: Anda tidak memiliki wewenang untuk persetujuan izin/sakit/cuti.',
    noReject: 'Akses Ditolak: Anda tidak memiliki izin untuk menolak pengajuan.',
    done: 'Pengajuan ini sudah selesai diproses.',
    notSpv: 'Pengajuan ini sudah diproses dan tidak berstatus Menunggu SPV.',
    rejected: (it, n) => `Pengajuan berhasil DITOLAK oleh ${n}.`,
    final: (it, n) => `✅ Pengajuan berhasil DISETUJUI FINAL oleh ${n}!\nStatus cuti/izin/sakit karyawan resmi aktif.`,
    stage1: (it, n) => `✅ Pengajuan berhasil disetujui tahap 1 oleh ${n}!\nDiteruskan ke Manager untuk persetujuan akhir (Final Approval).`,
  },
  overtime: {
    table: 'overtime', spv: 'perm_approve_ot_spv', mgr: 'perm_approve_ot_mgr',
    noAuthority: 'Akses Ditolak: Anda tidak memiliki wewenang untuk persetujuan lembur.',
    noReject: 'Akses Ditolak: Anda tidak memiliki izin untuk menolak pengajuan lembur.',
    done: 'Pengajuan lembur ini sudah selesai diproses.',
    notSpv: 'Pengajuan lembur ini sudah diproses dan tidak berstatus Menunggu SPV.',
    rejected: (it, n) => `Pengajuan lembur ${it.user_name} berhasil DITOLAK oleh ${n}.`,
    final: (it, n) => `✅ Pengajuan lembur ${it.user_name} (${it.date}) berhasil DISETUJUI FINAL oleh ${n}!\nData lembur terkunci permanen.`,
    stage1: (it, n) => `✅ Pengajuan lembur ${it.user_name} (${it.date}) berhasil disetujui tahap 1 oleh ${n}!\nDiteruskan ke Manager untuk persetujuan akhir (Final Approval).`,
  },
};

export const DECISIONS = ['approved', 'approve_spv', 'rejected'];

/** updateLeaveStatus / updateOvertimeStatusAndLock — dijalankan dalam transaksi dengan baris dikunci (FOR UPDATE). */
export async function decide(kind, warehouse, id, action, actor) {
  const k = KIND[kind];
  if (!DECISIONS.includes(action)) throw new ValidationError('Aksi tidak valid.');
  const canSpv = hasPermission(actor, k.spv);
  const canMgr = hasPermission(actor, k.mgr);
  const canReject = hasPermission(actor, 'perm_reject_submission');
  if (isAdmin(actor) && !canSpv && !canMgr) {
    throw new HttpError(403, 'Akses Ditolak: Akun Administrator tidak dapat melakukan persetujuan (approval). Berikan izin khusus jika ingin menyetujui.');
  }
  if (!canSpv && !canMgr && !canReject) throw new HttpError(403, k.noAuthority);

  const name = actor.name || '';
  const role = String(actor.role || '').toUpperCase();
  return getDb().transaction(async (trx) => {
    const item = await trx(k.table).where({ id, warehouse }).forUpdate().first();
    if (!item) throw new HttpError(404, 'Pengajuan tidak ditemukan.');
    const now = new Date().toISOString();
    let patch; let message;

    if (action === 'rejected') {
      if (!canReject) throw new HttpError(403, k.noReject);
      // Legacy hanya menampilkan tombol Tolak pada pengajuan yang masih menunggu (SPV: hanya "Menunggu SPV").
      if (!PENDING.includes(item.status) || (!canMgr && item.status !== 'pending')) throw new HttpError(409, k.done);
      patch = { status: 'rejected', rejected_by: `${name || 'Petugas'} (${role})`, rejected_at: now };
      message = k.rejected(item, name);
    } else if (canMgr && !(action === 'approve_spv' && canSpv)) {
      // Urutan legacy: 'approved' + Manager -> final; 'approve_spv' + SPV -> tahap 1; selain itu Manager -> final.
      if (!PENDING.includes(item.status)) throw new HttpError(409, k.done);
      const mgrRole = role || 'MANAGER';
      const spvBy = item.spv_approved_by || `Disetujui Langsung (${mgrRole})`;
      patch = {
        status: 'approved',
        mgr_approved_by: `${name || 'Manager'} (${mgrRole})`, mgr_approved_at: now,
        spv_approved_by: spvBy, spv_approved_at: item.spv_approved_by ? item.spv_approved_at : now,
        approved_by: `${spvBy} & ${name || 'Manager'}`, approved_at: now,
      };
      message = k.final(item, name);
    } else if (canSpv) {
      if (item.status !== 'pending') throw new HttpError(409, k.notSpv);
      patch = { status: 'pending_manager', spv_approved_by: `${name || 'Supervisor'} (${role || 'SUPERVISOR'})`, spv_approved_at: now };
      message = k.stage1(item, name);
    } else {
      throw new HttpError(403, k.noAuthority);
    }
    await trx(k.table).where({ id }).update({ ...patch, updated_at: now });
    return { message, status: patch.status };
  });
}

/** Hapus massal dari tab Rekap Pengajuan / Rekap Lembur (deleteSelectedReportLeaves / ...Overtime). */
export async function deleteRequests(kind, warehouses, ids) {
  const label = kind === 'leave' ? 'data pengajuan' : 'data lembur';
  if (!Array.isArray(ids) || ids.length === 0) throw new ValidationError(`Pilih minimal 1 ${label} dengan mencentang kotak di tabel.`);
  if (ids.length > 5000) throw new ValidationError('Terlalu banyak data dipilih.');
  const clean = [...new Set(ids.map((x) => String(x ?? '').slice(0, 120)).filter(Boolean))];
  return getDb()(KIND[kind].table).whereIn('id', clean).whereIn('warehouse', warehouses).del();
}
