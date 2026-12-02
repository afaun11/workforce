// Tab "Record Absen" — markup dari legacy/index.html (#tab-content-records 2071-2233, modal 3675-3823); logika dari
// renderRecordsTable(), setRecordFilterQuick(), deleteSelectedRecords(), handleSaveManualAttendance(),
// handleSaveEditAttendance(), exportRecordsToExcel(). Simpan/hapus dicek ulang di server.
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Edit3, PlusCircle, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { sessionCan } from '../../lib/capability.js';
import { cleanStr, durationInfo, employeeLookup, fmtTimeWib, isLateIn } from '../../lib/attendanceInfo.js';
import { monthRangeWib, todayWib } from '../../lib/requests.js';
import BodyPortal from '../BodyPortal.jsx';

const LABEL = 'block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1';
const INPUT = 'w-full h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-slate-900 focus:outline-none';
const QUICK = 'px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold transition shadow-2xs';
const M_LABEL = 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1';
const M_FIELD = 'w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900';
const PAGE_BTN = 'w-7 h-7 rounded-lg border text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border-slate-300 transition';
const STAT = 'bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs';
const STAT_H = 'text-2xl font-black text-slate-900 font-mono tracking-tight leading-none';

function sorter(order) {
  const t = (r) => (r.checkInTime ? new Date(r.checkInTime).getTime() : 0);
  return (a, b) => {
    if (order === 'time_asc') return a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : t(a) - t(b);
    if (order === 'name_asc') return (a.userName || '').localeCompare(b.userName || '') || (b.date || '').localeCompare(a.date || '');
    if (order === 'name_desc') return (b.userName || '').localeCompare(a.userName || '') || (b.date || '').localeCompare(a.date || '');
    if (order === 'nik_asc') return (a.userNik || '').localeCompare(b.userNik || '', undefined, { numeric: true }) || (b.date || '').localeCompare(a.date || '');
    return a.date !== b.date ? (b.date || '').localeCompare(a.date || '') : t(b) - t(a); // time_desc
  };
}

export default function RecordsTab({ session }) {
  const warehouse = session.warehouse;
  const can = (...k) => sessionCan(session, ...k);
  const canDelete = can('perm_rep_reset_att') && !session.isScanner;
  const range = useMemo(() => monthRangeWib(), []);
  const [f, setF] = useState(() => ({ search: '', sort: 'time_desc', start: range.first, end: todayWib() }));
  const [applied, setApplied] = useState(() => ({ start: range.first, end: todayWib() }));
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [filterOpen, setFilterOpen] = useState(true);
  const [modal, setModal] = useState(null); // { mode: 'manual' } | { mode: 'edit', rec }
  const [now, setNow] = useState(() => Date.now()); // acuan Miss Scan / Sedang Shift = saat data dimuat

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ start: applied.start, end: applied.end });
    api(`/api/reports/attendance?${qs}`, { signal: ctrl.signal })
      .then((d) => {
        setNow(Date.now());
        setData(d);
        if (d.start !== applied.start || d.end !== applied.end) { setF((x) => ({ ...x, start: d.start, end: d.end })); setApplied({ start: d.start, end: d.end }); }
      })
      .catch((err) => { if (err?.name !== 'AbortError') { setData((x) => x ?? { records: [], employees: [] }); window.alert(err.message); } });
    return () => ctrl.abort();
  }, [applied, tick, warehouse]);

  // legacy: setiap renderRecordsTable(true) membaca tanggal terkini & kembali ke halaman 1
  // Ambil ulang dari server hanya bila tanggal berubah (atau tombol "Cari Data"); cari/urut diproses di browser.
  const rerender = (next = {}, force = false) => {
    setF((x) => ({ ...x, ...next }));
    const s = next.start ?? f.start; const e = next.end ?? f.end;
    setApplied((a) => (a.start === s && a.end === e ? a : { start: s, end: e }));
    if (force) reload();
    setPage(1);
  };
  const quick = (mode) => {
    const today = todayWib();
    if (mode === 'today') rerender({ start: today, end: today });
    else if (mode === 'month') rerender({ start: range.first, end: today });
    else rerender({ start: '', end: '' });
  };

  const employees = useMemo(() => data?.employees ?? [], [data]);
  const lookup = useMemo(() => employeeLookup(employees), [employees]);
  const filtered = useMemo(() => {
    const osMap = new Map();
    for (const u of employees) {
      const os = (u.outsource || 'Internal').toLowerCase();
      if (u.nik) osMap.set(u.nik.toUpperCase(), os);
      if (u.name) osMap.set(cleanStr(u.name), os);
      if (u.id) osMap.set(u.id, os);
    }
    const q = f.search.toLowerCase().trim();
    return (data?.records ?? []).filter((a) => {
      if (!q) return true;
      const uOS = (a.userNik && osMap.get(a.userNik.toUpperCase())) || (a.userName && osMap.get(cleanStr(a.userName))) || (a.userId && osMap.get(a.userId)) || (a.outsource || '').toLowerCase();
      return a.userName?.toLowerCase().includes(q) || a.userNik?.toLowerCase().includes(q) || a.dept?.toLowerCase().includes(q) || a.warehouse?.toLowerCase().includes(q) || uOS.includes(q);
    }).sort(sorter(f.sort));
  }, [data, employees, f.search, f.sort]);

  const stats = useMemo(() => {
    let late = 0; let miss = 0;
    for (const a of filtered) { if (isLateIn(a)) late++; if (!a.checkOutTime && durationInfo(a, now).isMissScan) miss++; }
    const total = filtered.length;
    const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
    return { total, late, normal: total - late, miss, latePct: pct(late), normalPct: pct(total - late), missPct: pct(miss) };
  }, [filtered, now]);
  const periodLabel = applied.start && applied.end ? `${applied.start} s/d ${applied.end}` : applied.start ? `Mulai ${applied.start}` : applied.end ? `Hingga ${applied.end}` : `Semua rentang (Gudang ${warehouse})`;

  const total = filtered.length;
  const all = pageSize >= 999999;
  const totalPages = all ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(Math.max(page, 1), totalPages);
  const startIdx = all ? 0 : (cur - 1) * pageSize;
  const endIdx = all ? total : Math.min(startIdx + pageSize, total);
  const pageRows = filtered.slice(startIdx, endIdx);
  const allChecked = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));

  const toggleRow = (id, on) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const toggleAll = (on) => setSelected((s) => { const n = new Set(s); pageRows.forEach((r) => (on ? n.add(r.id) : n.delete(r.id))); return n; });

  const removeIds = async (ids, single) => {
    try {
      await api('/api/attendance/delete', { method: 'POST', body: { ids } });
      setSelected((s) => { const n = new Set(s); ids.forEach((i) => n.delete(i)); return n; });
      reload();
      window.alert(single ? '✅ Catatan presensi berhasil dihapus secara permanen dari sistem.' : `✅ Berhasil menghapus ${ids.length} catatan presensi secara permanen dari sistem.`);
    } catch (err) { window.alert(err.message); }
  };
  const deleteSelected = () => {
    if (!canDelete) { window.alert('Akses Ditolak: Anda tidak memiliki izin Admin untuk menghapus record absen.'); return; }
    if (selected.size === 0) { window.alert('Pilih minimal 1 catatan presensi dengan mencentang kotak di tabel.'); return; }
    if (!window.confirm(`⚠ PERINGATAN HAPUS MASAL:\nApakah Anda yakin ingin MENGHAPUS ${selected.size} record presensi terpilih secara permanen?`)) return;
    removeIds([...selected], false);
  };
  const deleteOne = (id) => {
    if (!window.confirm('Apakah Anda yakin ingin menghapus catatan presensi ini secara permanen?')) return;
    removeIds([id], true);
  };
  const canEdit = can('perm_att_edit');
  const openManual = () => { if (!canEdit) { window.alert('Akses Ditolak: Anda tidak memiliki izin untuk menginput presensi manual.'); return; } setModal({ mode: 'manual' }); };
  const openEdit = (rec) => { if (!canEdit) { window.alert('Akses Ditolak: Anda tidak memiliki izin untuk mengoreksi data presensi.'); return; } setModal({ mode: 'edit', rec }); };

  const exportExcel = () => {
    if (!can('perm_rep_download_excel')) { window.alert('Akses Ditolak: Anda tidak memiliki izin untuk mengunduh laporan ke Excel.'); return; }
    if (filtered.length === 0) { window.alert('Tidak ada data record presensi yang cocok dengan pencarian / filter untuk diekspor ke Excel.'); return; }
    const rows = filtered.map((r, i) => {
      const emp = lookup(r);
      const dur = durationInfo(r, now);
      const masuk = isLateIn(r) ? 'Late In' : 'Normal';
      const pulang = dur.isMissScan ? 'Miss Scan' : dur.statusOut;
      return {
        No: i + 1, Tanggal: r.date, Gudang: r.warehouse || warehouse, NIK: emp ? emp.nik : r.userNik || '-', 'Nama Karyawan': emp ? emp.name : r.userName || '-',
        Outsourcing: emp ? emp.outsource || 'Internal' : r.outsource || 'Internal', Departemen: emp ? emp.dept : r.dept || '',
        'Jam Masuk': r.checkInTime ? fmtTimeWib(r.checkInTime) : '-',
        'Jam Pulang': dur.isMissScan ? 'Miss Scan' : (r.checkOutTime ? fmtTimeWib(r.checkOutTime) : (dur.isOngoing ? 'Sedang Shift' : 'Miss Scan')),
        'Durasi Kerja': dur.durationStr, 'Status Kehadiran': masuk, 'Status Kepulangan': pulang,
        Keterangan: `${masuk} - ${pulang}${r.notes && r.notes !== '-' ? ` (${r.notes})` : ''}`,
      };
    });
    const wb = XLSX.utils.book_new();
    const sheet = `Record_Absen_${warehouse}`;
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheet);
    const q = f.search.toLowerCase().trim();
    const searchTag = q ? `_${q.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const periodTag = applied.start || applied.end ? `_${applied.start || 'awal'}_sd_${applied.end || 'akhir'}` : '_semua';
    XLSX.writeFile(wb, `${sheet}${searchTag}${periodTag}.xlsx`);
  };

  const pageButtons = () => {
    if (totalPages <= 1) return null;
    const sp = Math.max(1, cur - 2); const ep = Math.min(totalPages, cur + 2);
    const nav = (dis) => `px-2.5 py-1 rounded-lg border text-xs font-semibold ${dis ? 'bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300 shadow-2xs transition'}`;
    const out = [<button key="prev" type="button" disabled={cur === 1} onClick={() => setPage(cur - 1)} className={nav(cur === 1)}>Prev</button>];
    if (sp > 1) { out.push(<button key="p1" type="button" onClick={() => setPage(1)} className={PAGE_BTN}>1</button>); if (sp > 2) out.push(<span key="d1" className="px-1 text-slate-400">...</span>); }
    for (let p = sp; p <= ep; p++) out.push(<button key={p} type="button" onClick={() => setPage(p)} className={`w-7 h-7 rounded-lg border text-xs font-bold ${p === cur ? 'bg-slate-900 text-white border-slate-900' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300 shadow-2xs transition'}`}>{p}</button>);
    if (ep < totalPages) { if (ep < totalPages - 1) out.push(<span key="d2" className="px-1 text-slate-400">...</span>); out.push(<button key="pl" type="button" onClick={() => setPage(totalPages)} className={PAGE_BTN}>{totalPages}</button>); }
    out.push(<button key="next" type="button" disabled={cur === totalPages} onClick={() => setPage(cur + 1)} className={nav(cur === totalPages)}>Next</button>);
    return out;
  };

  return (
    <div id="tab-content-records" className="space-y-4">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-2.5 flex items-center justify-between border-b border-slate-200/80 bg-slate-100/60">
            <div className="flex items-center gap-2"><span className="text-xs font-bold text-slate-800">Filter &amp; Pengurutan Record</span></div>
            <button type="button" onClick={() => setFilterOpen((o) => !o)} aria-expanded={filterOpen} className="inline-flex items-center text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition">
              <span className="card-toggle-text">{filterOpen ? 'Sembunyikan Filter' : 'Buka Filter'}</span>
            </button>
          </div>
          <div id="filter-body-records" className={`p-4 space-y-3.5${filterOpen ? '' : ' hidden'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="record-search-input" className={LABEL}>Cari Karyawan</label>
                <input type="text" id="record-search-input" value={f.search} maxLength={80} onChange={(e) => rerender({ search: e.target.value })} placeholder="Cari nama / NIK..." className={INPUT} />
              </div>
              <div>
                <label htmlFor="record-sort-order" className={LABEL}>Urutan Presensi</label>
                <select id="record-sort-order" value={f.sort} onChange={(e) => rerender({ sort: e.target.value })} className={INPUT}>
                  <option value="time_desc">Waktu Terbaru (Paling Baru di Atas)</option>
                  <option value="time_asc">Waktu Terlama (Paling Awal di Atas)</option>
                  <option value="name_asc">Nama Karyawan (A &rarr; Z)</option>
                  <option value="name_desc">Nama Karyawan (Z &rarr; A)</option>
                  <option value="nik_asc">Nomor Urut NIK (Kecil &rarr; Besar)</option>
                </select>
              </div>
              <div>
                <label htmlFor="record-start-date" className={LABEL}>Dari Tanggal</label>
                <input type="date" id="record-start-date" value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} className={INPUT} />
              </div>
              <div>
                <label htmlFor="record-end-date" className={LABEL}>Sampai Tanggal</label>
                <input type="date" id="record-end-date" value={f.end} onChange={(e) => setF((x) => ({ ...x, end: e.target.value }))} className={INPUT} />
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs pt-1">
              <span className="text-[11px] font-bold text-slate-500">Filter Cepat:</span>
              <button type="button" onClick={() => quick('today')} className={QUICK}>Hari Ini</button>
              <button type="button" onClick={() => quick('month')} className={QUICK}>Bulan Ini</button>
              <button type="button" onClick={() => quick('all')} className={QUICK}>Semua Data</button>
            </div>
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 flex-wrap">
              <button type="button" onClick={() => rerender({}, true)} className="h-9 px-5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">Cari Data</button>
              <div className="flex items-center gap-2 flex-wrap">
                <button id="btn-delete-selected-records" type="button" onClick={deleteSelected} className={`${canDelete ? 'inline-flex' : 'hidden'} h-9 px-4 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition shadow-xs items-center gap-1.5${selected.size === 0 ? ' opacity-50 pointer-events-none' : ''}`} title="Hapus Catatan Presensi Terpilih (Khusus Admin)">
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>Hapus Pilihan (<span id="count-selected-records-badge">{selected.size}</span>)</span>
                </button>
                <button type="button" onClick={openManual} className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center gap-1.5" title="Input Presensi Manual Karyawan (Khusus Admin / Koreksi Absen)">
                  <PlusCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Input Absen Manual</span>
                </button>
                <button type="button" onClick={exportExcel} className="h-9 px-5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">Download Record Excel</button>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-4">
          {[
            ['Jumlah Hadir', 'record-mini-total-hadir', stats.total, 'record-mini-period-label', periodLabel, 'text-[11px] font-medium text-slate-400 truncate'],
            ['Absen Normal', 'record-mini-absen-normal', stats.normal, 'record-mini-normal-pct', `${stats.normalPct}% Tepat Waktu`, 'text-[11px] font-medium text-slate-500'],
            ['Jumlah Late In', 'record-mini-late-in', stats.late, 'record-mini-late-pct', `${stats.latePct}% Terlambat`, 'text-[11px] font-medium text-slate-500'],
            ['Miss Scan', 'record-mini-miss-scan', stats.miss, 'record-mini-miss-scan-sub', `${stats.missPct}% Belum Tap Pulang`, 'text-[11px] font-medium text-slate-500 truncate'],
          ].map(([title, id, val, subId, sub, subCls]) => (
            <div key={id} className={STAT}>
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
                <h3 id={id} className={STAT_H}>{val}</h3>
                <p id={subId} className={subCls}>{sub}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto custom-scroll border border-slate-200 rounded-2xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 font-extrabold uppercase border-b border-slate-200">
              <tr>
                <th className="p-3 text-center border-r border-slate-200 w-10">
                  <input type="checkbox" id="check-all-records" checked={allChecked} onChange={(e) => toggleAll(e.target.checked)} className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-slate-300 cursor-pointer" title="Pilih Semua Record" />
                </th>
                {['No', 'Tanggal', 'Gudang', 'NIK', 'Nama Karyawan', 'Outsourcing', 'Departemen', 'Jam Masuk', 'Jam Pulang', 'Durasi Kerja', 'Keterangan Status'].map((h) => <th key={h} className="p-3.5 border-r border-slate-200">{h}</th>)}
                <th className="p-3.5 text-right min-w-[80px]">Aksi</th>
              </tr>
            </thead>
            <tbody id="records-table-body" className="divide-y divide-slate-100">
              {data && total === 0 && <tr><td colSpan={13} className="p-8 text-center text-xs text-slate-400 font-medium bg-white">Tidak ada record absensi pada rentang tanggal ini.</td></tr>}
              {pageRows.map((rec, idx) => {
                const emp = lookup(rec);
                const dur = durationInfo(rec, now);
                const wh = rec.warehouse || warehouse;
                const late = isLateIn(rec);
                const showNotes = rec.notes && !['Tepat Waktu', 'Terlambat', '-'].includes(rec.notes);
                return (
                  <tr key={rec.id} className="hover:bg-slate-50 transition border-b border-slate-100">
                    <td className="p-3 text-center border-r border-slate-100">
                      <input type="checkbox" name="record-row-check" value={rec.id} checked={selected.has(rec.id)} onChange={(e) => toggleRow(rec.id, e.target.checked)} aria-label={`Pilih record ${rec.userName}`} className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-slate-300 cursor-pointer" />
                    </td>
                    <td className="p-3.5 border-r border-slate-100 font-mono text-slate-500 font-bold">{startIdx + idx + 1}</td>
                    <td className="p-3.5 border-r border-slate-100 font-bold text-slate-900 whitespace-nowrap">{rec.date}</td>
                    <td className="p-3.5 border-r border-slate-100 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${wh === 'MAI' ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-sky-50 text-sky-900 border-sky-200'} font-mono`}>{wh}</span>
                    </td>
                    <td className="p-3.5 border-r border-slate-100 font-mono text-slate-700 font-bold whitespace-nowrap">{emp ? emp.nik : rec.userNik || '-'}</td>
                    <td className="p-3.5 border-r border-slate-100 font-bold text-slate-900">{emp ? emp.name : rec.userName || '-'}</td>
                    <td className="p-3.5 border-r border-slate-100 font-semibold text-slate-700 whitespace-nowrap text-[11px]">{emp ? emp.outsource || 'Internal' : rec.outsource || 'Internal'}</td>
                    <td className="p-3.5 border-r border-slate-100 uppercase font-mono text-[11px] text-slate-600">{emp ? emp.dept : rec.dept || '-'}</td>
                    <td className="p-3.5 border-r border-slate-100 font-mono text-slate-800 font-semibold whitespace-nowrap">{fmtTimeWib(rec.checkInTime)} WIB</td>
                    <td className="p-3.5 border-r border-slate-100 font-mono text-slate-700 whitespace-nowrap">
                      {rec.checkOutTime ? `${fmtTimeWib(rec.checkOutTime)} WIB` : (dur.isMissScan ? <span className="text-rose-600 font-bold italic text-[11px]">Miss Scan (-)</span> : <span className="text-amber-600 font-medium italic text-[11px]">Sedang Shift</span>)}
                    </td>
                    <td className="p-3.5 border-r border-slate-100 font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {dur.isMissScan ? <><span className="font-bold text-slate-900 font-mono">7 Jam</span> <span className="text-[10px] text-rose-600 font-semibold">(Miss Scan)</span></> : dur.durationStr}
                    </td>
                    <td className="p-3.5 border-r border-slate-100">
                      <div className="flex flex-col gap-1 items-start">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {late
                            ? <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200 shadow-2xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-slate-400" />Late In</span>
                            : <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-50 text-slate-800 border border-slate-200 shadow-2xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-slate-900" />Normal</span>}
                          {rec.checkOutTime
                            ? <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs whitespace-nowrap">Sudah Pulang</span>
                            : dur.isMissScan
                              ? <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200 shadow-2xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-rose-500" />Miss Scan</span>
                              : <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 shadow-2xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />Sedang Shift</span>}
                        </div>
                        {showNotes && <div className="text-[10px] text-slate-500 font-medium italic mt-1"><span className="truncate max-w-[200px]">{rec.notes}</span></div>}
                      </div>
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <button type="button" onClick={() => openEdit(rec)} title="Koreksi Data Absen Ini" className="px-2.5 py-1 text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-[11px] font-bold transition inline-flex items-center gap-1 shadow-2xs">
                          <Edit3 className="w-3 h-3 text-slate-500" aria-hidden="true" /><span>Koreksi</span>
                        </button>
                        <button type="button" onClick={() => deleteOne(rec.id)} title="Hapus Record Absen Ini" className="px-2.5 py-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg text-[11px] font-semibold transition">Hapus</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div id="records-pagination-bar" className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
          <div className="flex items-center gap-2 flex-wrap">
            <span id="records-page-info" className="font-medium text-slate-700">{total === 0 ? (data ? 'Menampilkan 0 dari 0 data' : 'Menampilkan 0 - 0 dari 0 data') : `Menampilkan ${startIdx + 1} - ${endIdx} dari ${total} data`}</span>
            <span className="text-slate-300 hidden sm:inline">• </span>
            <label className="flex items-center gap-1.5 font-medium text-slate-600">
              <span>Baris per halaman:</span>
              <select id="records-page-size" value={all ? 'all' : String(pageSize)} onChange={(e) => { setPageSize(e.target.value === 'all' ? 999999 : Number(e.target.value)); setPage(1); }} className="h-7 px-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900">
                <option value="50">50 Baris</option>
                <option value="100">100 Baris</option>
                <option value="200">200 Baris</option>
                <option value="all">Tampilkan Semua</option>
              </select>
            </label>
          </div>
          <div id="records-pagination-controls" className="flex items-center gap-1">{pageButtons()}</div>
        </div>
      </div>

      {modal?.mode === 'manual' && <ManualModal session={session} onClose={() => setModal(null)} onSaved={() => { setModal(null); rerender({}, true); }} />}
      {modal?.mode === 'edit' && <EditModal rec={modal.rec} warehouse={warehouse} onClose={() => setModal(null)} onSaved={() => { setModal(null); rerender({}, true); }} />}
    </div>
  );
}

const wibHms = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Jakarta' });
const wibDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

function TimeFields({ f, set, prefix }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${prefix}-in-time`} className={M_LABEL}>Jam Masuk (WIB) *</label>
          <input type="time" id={`${prefix}-in-time`} required step="1" value={f.inTime} onChange={set('inTime')} className={`${M_FIELD} font-mono`} />
        </div>
        <div>
          <label htmlFor={`${prefix}-in-status`} className={M_LABEL}>Status Masuk</label>
          <select id={`${prefix}-in-status`} value={f.inStatus} onChange={set('inStatus')} className={M_FIELD}>
            <option value="on_time">Tepat Waktu (Normal)</option>
            <option value="late">Terlambat (Late In)</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${prefix}-out-time`} className={M_LABEL}>Jam Pulang (WIB)</label>
          <input type="time" id={`${prefix}-out-time`} step="1" value={f.outTime} onChange={set('outTime')} className={`${M_FIELD} font-mono`} />
          <p className="text-[10px] text-slate-400 mt-0.5">Kosongkan jika Miss Scan / belum pulang</p>
        </div>
        <div>
          <label htmlFor={`${prefix}-cross-day`} className={M_LABEL}>Shift Lintas Hari?</label>
          <select id={`${prefix}-cross-day`} value={f.crossDay} onChange={set('crossDay')} className={M_FIELD}>
            <option value="no">Tidak (Pulang hari yang sama)</option>
            <option value="yes">Ya (Shift Malam, pulang pagi esok harinya)</option>
          </select>
        </div>
      </div>
    </>
  );
}

function ModalShell({ id, title, sub, onClose, children }) {
  return (
    <BodyPortal>
      <div id={id} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
        <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto custom-scroll">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 id={`${id}-title`} className="font-extrabold text-base text-slate-900">{title}</h3>
              <p className="text-[11px] text-slate-500">{sub}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Tutup" className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
          </div>
          {children}
        </div>
      </div>
    </BodyPortal>
  );
}

function ManualModal({ session, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ warehouse: session.warehouse, date: todayWib(), nik: '', inTime: '08:00:00', outTime: '17:00:00', inStatus: 'on_time', crossDay: 'no', notes: 'Input Manual Admin' }));
  const [emps, setEmps] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  useEffect(() => {
    const ctrl = new AbortController();
    api(`/api/employees?warehouse=${f.warehouse}`, { signal: ctrl.signal })
      .then((d) => {
        const list = d.employees.filter((u) => !['admin', 'manager', 'superadmin'].includes(String(u.role || '').toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
        setEmps(list);
        setF((x) => ({ ...x, nik: list[0]?.nik ?? '' }));
      })
      .catch((err) => { if (err?.name !== 'AbortError') { setEmps([]); setF((x) => ({ ...x, nik: '' })); window.alert(err.message); } });
    return () => ctrl.abort();
  }, [f.warehouse]);
  const submit = async (e) => {
    e.preventDefault();
    if (!f.nik || !f.date || !f.inTime) { window.alert('Harap lengkapi Karyawan, Tanggal, dan Jam Masuk!'); return; }
    setBusy(true);
    try {
      const r = await api('/api/attendance/manual', { method: 'POST', body: f });
      window.alert(`✅ Berhasil menambahkan presensi manual untuk ${r.userName} pada tanggal ${f.date}!`);
      onSaved();
    } catch (err) { window.alert(err.message); setBusy(false); }
  };
  return (
    <ModalShell id="modal-manual-attendance" title="Input Presensi Manual" sub="Tambah riwayat absensi masuk & pulang karyawan secara manual" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="man-att-wh" className={M_LABEL}>Gudang Penempatan *</label>
            <select id="man-att-wh" value={f.warehouse} onChange={(e) => { setEmps(null); set('warehouse')(e); }} className={M_FIELD}>
              <option value="MBI">Gudang MBI</option>
              <option value="MAI">Gudang MAI</option>
            </select>
          </div>
          <div>
            <label htmlFor="man-att-date" className={M_LABEL}>Tanggal Presensi *</label>
            <input type="date" id="man-att-date" required value={f.date} onChange={set('date')} className={M_FIELD} />
          </div>
        </div>
        <div>
          <label htmlFor="man-att-emp" className={M_LABEL}>Pilih Karyawan *</label>
          <select id="man-att-emp" required value={f.nik} onChange={set('nik')} className={M_FIELD}>
            {emps && emps.length === 0 && <option value="">(Tidak ada karyawan aktif di Gudang {f.warehouse})</option>}
            {(emps ?? []).map((u) => <option key={u.nik} value={u.nik}>{u.name} ({u.nik}) - [{f.warehouse}] {u.dept || 'OPERASIONAL'}</option>)}
          </select>
        </div>
        <TimeFields f={f} set={set} prefix="man-att" />
        <div>
          <label htmlFor="man-att-notes" className={M_LABEL}>Catatan Presensi</label>
          <input type="text" id="man-att-notes" maxLength={300} value={f.notes} onChange={set('notes')} placeholder="Contoh: Input Manual Admin / Koreksi Shift" className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900" />
        </div>
        <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-700 transition">Batal</button>
          <button type="submit" disabled={busy} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md transition">Simpan Presensi</button>
        </div>
      </form>
    </ModalShell>
  );
}

function EditModal({ rec, warehouse, onClose, onSaved }) {
  const wh = rec.warehouse || warehouse;
  const [f, setF] = useState(() => ({
    date: rec.date || '',
    inTime: rec.checkInTime ? wibHms(rec.checkInTime) : '',
    outTime: rec.checkOutTime ? wibHms(rec.checkOutTime) : '',
    crossDay: rec.checkOutTime && wibDay(rec.checkOutTime) !== (rec.checkInTime ? wibDay(rec.checkInTime) : rec.date) ? 'yes' : 'no',
    inStatus: rec.checkInStatus === 'late' ? 'late' : 'on_time',
    notes: rec.notes || '',
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (!f.date || !f.inTime) { window.alert('Harap lengkapi Tanggal dan Jam Masuk!'); return; }
    setBusy(true);
    try {
      await api(`/api/attendance/${encodeURIComponent(rec.id)}`, { method: 'PUT', body: f });
      window.alert('✅ Data presensi berhasil diperbarui!');
      onSaved();
    } catch (err) { window.alert(err.message); setBusy(false); }
  };
  return (
    <ModalShell id="modal-edit-attendance" title="Koreksi Data Absensi" sub="Edit jam masuk, jam pulang, tanggal, dan status presensi" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
          <div>
            <p id="edit-att-name-display" className="font-extrabold text-xs text-slate-900">{rec.userName || 'Karyawan'}</p>
            <p id="edit-att-nik-display" className="font-mono text-[11px] text-slate-500">NIK: {rec.userNik || '-'}</p>
          </div>
          <span id="edit-att-wh-badge" className={`px-2 py-0.5 rounded text-[10px] font-extrabold font-mono ${wh === 'MAI' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}>{wh}</span>
        </div>
        <div>
          <label htmlFor="edit-att-date" className={M_LABEL}>Tanggal Presensi *</label>
          <input type="date" id="edit-att-date" required value={f.date} onChange={set('date')} className={M_FIELD} />
        </div>
        <TimeFields f={f} set={set} prefix="edit-att" />
        <div>
          <label htmlFor="edit-att-notes" className={M_LABEL}>Catatan Presensi</label>
          <input type="text" id="edit-att-notes" maxLength={300} value={f.notes} onChange={set('notes')} placeholder="Contoh: Koreksi Jam Masuk / Koreksi Admin" className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900" />
        </div>
        <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-700 transition">Batal</button>
          <button type="submit" disabled={busy} className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-md transition">Simpan Koreksi</button>
        </div>
      </form>
    </ModalShell>
  );
}
