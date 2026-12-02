// Tab "Rekap Jam Kerja" — markup dari legacy/index.html (#tab-content-workhours, baris 2312-2408); logika dari
// initWorkHoursDateRange(), calculateWorkHoursData(), renderWorkHoursReport(), exportWorkHoursToExcel().
import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { api } from '../../lib/api.js';
import { sessionCan } from '../../lib/capability.js';
import { cleanStr, durationInfo } from '../../lib/attendanceInfo.js';
import { todayWib } from '../../lib/requests.js';

const LABEL = 'block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1';
const INPUT = 'w-full h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-slate-900 focus:outline-none';
const KPI = 'p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs';
const KPI_H = 'text-base sm:text-lg font-black text-slate-900 mt-0.5';
const hm = (mins) => `${Math.floor(mins / 60)} Jam ${mins % 60} Mnt`;
function defaultRange() {
  const end = todayWib();
  const d = new Date(`${end}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 6);
  return { start: d.toISOString().slice(0, 10), end };
}

/** calculateWorkHoursData(): jam efektif per karyawan (gabung per tanggal: masuk paling awal, pulang paling akhir). */
function calculate(employees, records, start, end, search, now) {
  const regular = employees.filter((u) => !u.system);
  let targetHours = 40;
  if (start && end) {
    const days = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1);
    targetHours = Math.round(Math.max(1, days / 7) * 40 * 10) / 10;
  }
  const byNik = new Map(); const byName = new Map(); const byId = new Map(); const atts = new Map();
  regular.forEach((e) => { atts.set(e, []); if (e.nik) byNik.set(e.nik.toUpperCase(), e); if (e.name) byName.set(cleanStr(e.name), e); if (e.id) byId.set(e.id, e); });
  for (const a of records) {
    if (!a.date || (start && a.date < start) || (end && a.date > end)) continue;
    const e = (a.userNik && byNik.get(a.userNik.toUpperCase())) || (a.userName && byName.get(cleanStr(a.userName))) || (a.userId && byId.get(a.userId));
    if (e) atts.get(e).push(a);
  }
  const q = search.toLowerCase().trim();
  const rows = []; let active = 0; let minsAll = 0; let hoursAll = 0; let achieved = 0;
  for (const e of regular) {
    if (q && !(e.name?.toLowerCase().includes(q) || e.nik?.toLowerCase().includes(q) || e.dept?.toLowerCase().includes(q))) continue;
    const byDate = {};
    for (const a of atts.get(e)) {
      const cur = byDate[a.date];
      if (!cur) byDate[a.date] = { checkInTime: a.checkInTime, checkOutTime: a.checkOutTime, date: a.date, notes: a.notes, checkInStatus: a.checkInStatus };
      else {
        if (a.checkInTime && (!cur.checkInTime || new Date(a.checkInTime) < new Date(cur.checkInTime))) cur.checkInTime = a.checkInTime;
        if (a.checkOutTime && (!cur.checkOutTime || new Date(a.checkOutTime) > new Date(cur.checkOutTime))) cur.checkOutTime = a.checkOutTime;
        if (a.notes && !cur.notes) cur.notes = a.notes;
      }
    }
    const days = Object.keys(byDate).length;
    if (days > 0) active++;
    const mins = Object.values(byDate).reduce((s, it) => s + durationInfo(it, now).effectiveMinutes, 0);
    const totalHours = Math.round((mins / 60) * 10) / 10;
    const targetMins = Math.round(targetHours * 60);
    const diff = mins - targetMins;
    const ok = mins >= targetMins;
    if (days > 0) { hoursAll += totalHours; minsAll += mins; if (ok) achieved++; }
    rows.push({
      nik: e.nik, name: e.name, outsource: e.outsource || 'Internal', dept: (e.dept || 'STAFF').toUpperCase(), days, mins, totalHours,
      worked: hm(mins), targetHours, diffText: `${diff >= 0 ? '+' : '-'}${hm(Math.abs(diff))}`, diffHours: Math.round((diff / 60) * 10) / 10, ok,
    });
  }
  const avgMins = active > 0 ? Math.round(minsAll / active) : 0;
  return { rows, active, achieved, avgText: hm(avgMins), avgHours: active > 0 ? Math.round((hoursAll / active) * 10) / 10 : 0 };
}

export default function WorkHoursTab({ session }) {
  const warehouse = session.warehouse;
  const def = useMemo(() => defaultRange(), []);
  const [f, setF] = useState(() => ({ search: '', ...def }));
  const [applied, setApplied] = useState(() => ({ ...def, seq: 0 }));
  const [data, setData] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    api(`/api/reports/workhours?${new URLSearchParams({ start: applied.start, end: applied.end })}`, { signal: ctrl.signal })
      .then((d) => { setNow(Date.now()); setData(d); })
      .catch((err) => { if (err?.name !== 'AbortError') window.alert(err.message); });
    return () => ctrl.abort();
  }, [applied, warehouse]);

  // legacy: tanggal kosong diisi ulang (7 hari terakhir), terbalik ditukar; terbaca saat cari / tombol Cari Data
  const apply = (next = {}) => {
    const { force, ...x } = { ...f, ...next };
    let start = x.start || def.start; let end = x.end || def.end;
    if (start > end) [start, end] = [end, start];
    setF({ ...x, start, end });
    setApplied((a) => (a.start === start && a.end === end && !force ? a : { start, end, seq: a.seq + 1 }));
  };
  const calc = useMemo(() => calculate(data?.employees ?? [], data?.records ?? [], applied.start, applied.end, f.search, now), [data, applied, f.search, now]);

  const exportExcel = () => {
    if (!sessionCan(session, 'perm_rep_download_excel')) { window.alert('Akses Ditolak: Anda tidak memiliki izin untuk mengunduh laporan ke Excel.'); return; }
    if (calc.rows.length === 0) { window.alert('Tidak ada data rekap jam kerja untuk diexport.'); return; }
    const { start, end } = applied;
    const aoa = [
      [`REKAP MONITORING JAM KERJA KARYAWAN - GUDANG ${warehouse}`],
      [`Periode: ${start || 'Awal'} s/d ${end || 'Akhir'} • Standar Kerja: 40 Jam / Minggu (Sehari 8 Jam Shift Terhitung 7 Jam Efektif, Potongan 1 Jam Istirahat)`],
      [],
      ['No', 'NIK', 'Nama Karyawan', 'Outsourcing', 'Departemen', 'Hari Hadir (Hari)', 'Total Jam Kerja (Jam & Menit)', 'Total Jam Desimal (Jam)', 'Target Mingguan (Jam)', 'Selisih Jam Kerja', 'Status Capaian Jam'],
      ...calc.rows.map((r, i) => [i + 1, r.nik, r.name, r.outsource, r.dept, r.days, r.worked, r.totalHours, r.targetHours, r.diffText, r.ok ? 'Tercapai (>= Target)' : 'Kurang (< Target)']),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [6, 14, 26, 15, 15, 14, 22, 18, 20, 20, 22].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Rekap_Jam_${warehouse}`);
    XLSX.writeFile(wb, `Rekap_Jam_Kerja_${warehouse}_${start || 'Awal'}_sd_${end || 'Akhir'}.xlsx`);
  };

  return (
    <div id="tab-content-workhours" className="space-y-4">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-2.5 flex items-center justify-between border-b border-slate-200/80 bg-slate-100/60">
            <div className="flex items-center gap-2"><span className="text-xs font-bold text-slate-800">Filter Periode Monitoring Jam Kerja</span></div>
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition">
              <span className="card-toggle-text">{open ? 'Sembunyikan Filter' : 'Buka Filter'}</span>
            </button>
          </div>
          <div id="filter-body-workhours" className={`p-4 space-y-3.5${open ? '' : ' hidden'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label htmlFor="workhours-search-input" className={LABEL}>Cari Karyawan</label>
                <input type="text" id="workhours-search-input" maxLength={80} value={f.search} onChange={(e) => apply({ search: e.target.value })} placeholder="Cari nama / NIK..." className={INPUT} />
              </div>
              <div>
                <label htmlFor="workhours-start-date" className={LABEL}>Dari Tanggal</label>
                <input type="date" id="workhours-start-date" value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} className={INPUT} />
              </div>
              <div>
                <label htmlFor="workhours-end-date" className={LABEL}>Sampai Tanggal</label>
                <input type="date" id="workhours-end-date" value={f.end} onChange={(e) => setF((x) => ({ ...x, end: e.target.value }))} className={INPUT} />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 flex-wrap">
              <button type="button" onClick={() => apply({ force: true })} className="h-9 px-5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">Cari Data</button>
              <button type="button" onClick={exportExcel} className="h-9 px-5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">Download Rekap Jam Kerja (Excel)</button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className={KPI}>
            <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Standar Kerja</span>
            <h4 className={KPI_H}>40 Jam / Minggu</h4>
            <p className="text-[10px] text-slate-500">7 Jam Kerja Efektif / Hari</p>
          </div>
          <div className={KPI}>
            <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Total Karyawan Hadir</span>
            <h4 id="kpi-wh-active-emp" className={KPI_H}>{calc.active} Orang</h4>
            <p className="text-[10px] text-slate-500">Mempunyai catatan jam masuk</p>
          </div>
          <div className={KPI}>
            <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Rata-rata Jam Kerja</span>
            <h4 id="kpi-wh-avg-hours" className={KPI_H}>{data ? <><span className="text-sm sm:text-base font-black text-slate-900">{calc.avgText}</span> <span className="text-[10px] font-bold text-slate-500 font-mono">({calc.avgHours} Jam)</span></> : '0.0 Jam'}</h4>
            <p className="text-[10px] text-slate-500">Rata-rata durasi per staf</p>
          </div>
          <div className={KPI}>
            <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Capai Target (&ge; 40 Jam)</span>
            <h4 id="kpi-wh-achieved-emp" className={KPI_H}>{calc.achieved} Orang</h4>
            <p className="text-[10px] text-slate-500">Karyawan capai/lebih 40 jam</p>
          </div>
        </div>

        <div className="overflow-x-auto custom-scroll border border-slate-200 rounded-2xl shadow-2xs">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 text-slate-800 font-black uppercase text-[11px] border-b border-slate-200">
              <tr>
                <th className="p-3.5 w-12 text-center border-r border-slate-200">No</th>
                <th className="p-3.5 min-w-[200px] border-r border-slate-200">Nama Karyawan</th>
                <th className="p-3.5 min-w-[100px] border-r border-slate-200">NIK</th>
                <th className="p-3.5 min-w-[110px] border-r border-slate-200">Outsourcing</th>
                <th className="p-3.5 min-w-[120px] border-r border-slate-200">Departemen</th>
                <th className="p-3.5 min-w-[100px] text-center border-r border-slate-200">Hari Hadir</th>
                <th className="p-3.5 min-w-[130px] text-center border-r border-slate-200">Total Jam Kerja</th>
                <th className="p-3.5 min-w-[120px] text-center border-r border-slate-200">Target (40 Jam)</th>
                <th className="p-3.5 min-w-[120px] text-center border-r border-slate-200">Selisih Jam</th>
                <th className="p-3.5 min-w-[150px] text-center border-slate-200">Status Capaian Jam</th>
              </tr>
            </thead>
            <tbody id="workhours-table-body" className="divide-y divide-slate-100 bg-white">
              {data && calc.rows.length === 0 && <tr><td colSpan={10} className="p-8 text-center text-slate-400 font-medium">Tidak ada data karyawan yang cocok dengan filter pencarian.</td></tr>}
              {calc.rows.map((r, i) => (
                <tr key={`${r.nik}-${i}`} className="hover:bg-slate-50 transition border-b border-slate-100">
                  <td className="p-3.5 text-center font-mono text-slate-400 font-bold border-r border-slate-100">{i + 1}</td>
                  <td className="p-3.5 font-extrabold text-slate-900 border-r border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-900 text-white font-black text-xs flex items-center justify-center shrink-0">{(r.name || 'K').charAt(0).toUpperCase()}</div>
                      <span className="truncate">{r.name}</span>
                    </div>
                  </td>
                  <td className="p-3.5 font-mono font-bold text-slate-700 border-r border-slate-100">{r.nik}</td>
                  <td className="p-3.5 border-r border-slate-100"><span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800">{r.outsource}</span></td>
                  <td className="p-3.5 font-semibold text-slate-600 uppercase text-[11px] border-r border-slate-100">{r.dept}</td>
                  <td className="p-3.5 text-center font-bold text-slate-800 border-r border-slate-100 font-mono">{r.days} Hari</td>
                  <td className="p-3.5 text-center font-mono font-black text-slate-900 border-r border-slate-100 bg-slate-50/50">
                    <div className="text-xs font-black text-slate-900 font-mono">{r.worked}</div>
                    <div className="text-[10px] text-slate-500 font-bold font-mono">({r.totalHours} Jam)</div>
                  </td>
                  <td className="p-3.5 text-center font-mono text-slate-500 border-r border-slate-100 font-bold">{r.targetHours} Jam</td>
                  <td className="p-3.5 text-center font-mono font-bold text-slate-800 border-r border-slate-100">
                    <div className="text-xs font-bold font-mono">{r.diffText}</div>
                    <div className="text-[10px] font-semibold font-mono text-slate-500">({r.diffHours >= 0 ? '+' : ''}{r.diffHours} Jam)</div>
                  </td>
                  <td className="p-3.5 text-center">
                    {r.ok
                      ? <span className="px-2 py-1 rounded-lg text-[10px] font-black bg-slate-900 text-white whitespace-nowrap">Tercapai ({r.diffText})</span>
                      : <span className="px-2 py-1 rounded-lg text-[10px] font-black bg-slate-100 text-slate-800 border border-slate-300 whitespace-nowrap">Kurang ({r.diffText})</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 text-[11px] text-slate-600 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span><b>Rumus:</b> Sehari shift 8 jam kerja terhitung <b>7 jam kerja efektif</b> (otomatis dipotong 1 jam istirahat untuk durasi &ge; 5 jam). Perhitungan presisi disesuaikan dalam format Jam &amp; Menit. Target standar 40 jam per minggu.</span>
          </div>
          <span className="font-bold text-slate-700">Khusus Monitoring Jam Kerja Karyawan</span>
        </div>
      </div>
    </div>
  );
}
