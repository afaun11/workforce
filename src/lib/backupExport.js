// "Download Excel 3-Sheet" & "Ekspor Cadangan Database (.json)" — port downloadMultiSheetExcelBackup(),
// generateRecordAbsenSheetData(), generateRekapPengajuanSheetData(), generateRekapLemburSheetData() dan
// exportFullDatabaseJSON() dari kode live 1 Des 2026. Data dari server (/api/backup/*), bukan localStorage.
import * as XLSX from 'xlsx';
import { api } from './api.js';
import { cleanStr, durationInfo, fmtTimeWib, isLateIn } from './attendanceInfo.js';
import { todayWib } from './requests.js';

/** sanitizeAttendanceNote(): buang label status lama yang tertulis di catatan. */
function sanitizeNote(raw) {
  let s = String(raw || '').trim();
  if (!s || s === '-') return '';
  for (let i = 0; i < 6; i++) {
    const before = s;
    s = s.replace(/(Normal|Late\s*In|Tepat\s*Waktu|Terlambat)\s*-\s*(Sudah\s*Pulang|Sedang\s*Shift|Miss\s*Scan|Tepat\s*Waktu|Terlambat|Normal|Late\s*In)?/gi, ' ');
    s = s.replace(/\b(Normal|Late\s*In|Sudah\s*Pulang|Sedang\s*Shift|Miss\s*Scan\s*Pulang|Miss\s*Scan|Tepat\s*Waktu|Terlambat|Selesai\s*Otomatis)\b/gi, ' ');
    s = s.replace(/[()|]+/g, ' ');
    s = s.replace(/^\s*(?:[-,.]|:)+\s*|\s*(?:[-,.]|:)+\s*$/g, ' '); // tanpa "[x:y]" agar tidak dibaca Tailwind sebagai class
    s = s.replace(/\s+/g, ' ').trim();
    if (s === before) break;
  }
  return !s || s === '-' || s.length < 2 ? '' : s;
}

/** formatCleanAttendanceKeterangan() */
function keterangan(statusMasuk, statusPulang, isMissScan, notes) {
  const masuk = /late|terlambat/i.test(statusMasuk) ? 'Terlambat' : 'Tepat Waktu';
  const sp = String(statusPulang || '').toLowerCase();
  const pulang = isMissScan || sp.includes('miss') ? 'Miss Scan' : sp.includes('pulang') || sp.includes('selesai') ? 'Sudah Pulang' : 'Sedang Shift';
  const extra = sanitizeNote(notes);
  return extra ? `${masuk} - ${pulang} (${extra})` : `${masuk} - ${pulang}`;
}

function recordAbsenRows(list, now) {
  const rows = [['No', 'Tanggal', 'NIK', 'Nama Karyawan', 'Departemen', 'Jam Masuk', 'Jam Pulang', 'Durasi Kerja', 'Status Kehadiran', 'Status Kepulangan', 'Keterangan', 'Gudang']];
  let no = 1;
  for (const w of list) {
    const byName = new Map(); const byNik = new Map(); const byId = new Map();
    for (const u of w.employees) {
      if (u.name) byName.set(cleanStr(u.name), u);
      if (u.nik) byNik.set(u.nik.toUpperCase(), u);
      byId.set(u.id, u);
    }
    for (const r of w.attendance) {
      const emp = (r.userName && byName.get(cleanStr(r.userName))) || (r.userNik && byNik.get(r.userNik.toUpperCase())) || (r.userId && byId.get(r.userId)) || null;
      const dur = durationInfo(r, now);
      const statusMasuk = isLateIn(r) ? 'Late In' : 'Normal';
      const statusPulang = dur.isMissScan ? 'Miss Scan' : dur.statusOut;
      const jamPulang = dur.isMissScan ? 'Miss Scan' : r.checkOutTime ? fmtTimeWib(r.checkOutTime) : dur.isOngoing ? 'Sedang Shift' : 'Miss Scan';
      rows.push([
        no++, r.date || '', emp ? emp.nik : r.userNik || '-', emp ? emp.name : r.userName || '-',
        ((emp ? emp.dept : r.dept) || 'STAFF').toUpperCase(),
        r.checkInTime ? fmtTimeWib(r.checkInTime) : '-', jamPulang,
        dur.isMissScan ? '7 Jam (Miss Scan)' : dur.durationStr, statusMasuk, statusPulang,
        keterangan(statusMasuk, statusPulang, dur.isMissScan, r.notes), w.warehouse,
      ]);
    }
  }
  return rows;
}

const LEAVE_STATUS = { approved: 'Disetujui', rejected: 'Ditolak' };
function pengajuanRows(list) {
  const rows = [['No', 'Nama Karyawan', 'NIK', 'Departemen', 'Jenis Pengajuan', 'Dari Tanggal', 'Sampai Tanggal', 'Alasan', 'Status', 'Gudang']];
  let no = 1;
  for (const w of list) {
    const byNik = new Map(w.employees.filter((u) => u.nik).map((u) => [u.nik, u]));
    const sorted = [...w.leaves].sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
    for (const lv of sorted) {
      const emp = byNik.get(lv.userNik);
      rows.push([
        no++, lv.userName || '-', lv.userNik || '-', emp ? (emp.dept || '').toUpperCase() : '-', (lv.type || '').toUpperCase(),
        lv.startDate || '', lv.endDate || '', lv.reason || '', LEAVE_STATUS[lv.status] || 'Pending', w.warehouse,
      ]);
    }
  }
  return rows;
}

function lemburRows(list) {
  const rows = [['No', 'Nama Karyawan', 'NIK', 'Departemen', 'Tanggal Lembur', 'Jam Mulai', 'Jam Selesai', 'Total Jam', 'Kompensasi/Jam', 'Estimasi Upah', 'Keterangan Tugas', 'Status Approval', 'Gudang']];
  let no = 1;
  for (const w of list) {
    const sorted = [...w.overtime].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.startTime || '').localeCompare(String(a.startTime || '')));
    for (const o of sorted) {
      const hours = Number(o.effectiveHours) || Number(o.totalHours) || 0;
      const nominal = Number(o.nominal) || 0;
      rows.push([
        no++, o.userName || '-', o.userNik || '-', (o.dept && o.dept !== '-' ? o.dept : 'STAFF').toUpperCase(), o.date || '',
        o.startTime || '-', o.endTime || '-', hours, hours > 0 ? Math.round(nominal / hours) : 0, nominal,
        o.reason || '', (o.status || 'approved').toUpperCase(), w.warehouse,
      ]);
    }
  }
  return rows;
}

const scopeTag = (scope, warehouse) => (scope === 'ALL' ? 'SEMUA' : scope === 'CURRENT' ? warehouse : scope);

/** downloadMultiSheetExcelBackup(): 1 file .xlsx berisi sheet yang punya data. Mengembalikan nama berkas. */
export async function downloadExcel3Sheet(scope, warehouse) {
  const r = await api(`/api/backup/rekap?scope=${encodeURIComponent(scope)}`);
  const now = Date.now();
  const sheets = [
    ['RECORD ABSEN', recordAbsenRows(r.warehouses, now)],
    ['REKAP PENGAJUAN', pengajuanRows(r.warehouses)],
    ['REKAP LEMBUR', lemburRows(r.warehouses)],
  ].filter(([, rows]) => rows.length > 1);
  if (sheets.length === 0) return null;
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  const file = `BACKUP_REKAP_ABSEN_${scopeTag(scope, warehouse)}_${todayWib()}.xlsx`;
  XLSX.writeFile(wb, file);
  return { file, sheets: sheets.map(([name, rows]) => `${name} (${rows.length - 1} baris)`) };
}

/** exportFullDatabaseJSON() versi server: cadangan .json tanpa password. Hanya unduh. */
export async function downloadFullBackup(scope, warehouse) {
  const r = await api(`/api/backup/export?scope=${encodeURIComponent(scope)}`);
  const payload = { app: r.app, format: r.format, generatedAt: r.generatedAt, data: r.data };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const file = `WFM_CADANGAN_${scopeTag(scope, warehouse)}_${todayWib()}.json`;
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const counts = Object.entries(r.data).map(([wh, d]) => `${wh}: ${d.users.length} karyawan, ${d.attendance.length} absen, ${d.leaves.length} pengajuan, ${d.overtime.length} lembur`);
  return { file, counts };
}
