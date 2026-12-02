// Tab "Rekap Matriks" — markup dari legacy/index.html (#tab-content-matrix, baris 2236-2310); logika dari
// renderMatrixTable(), populateMatrixOSDropdown(), copyMatrixTable(), exportMatrixToExcel().
import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { api } from '../../lib/api.js';
import { sessionCan } from '../../lib/capability.js';
import { cleanStr } from '../../lib/attendanceInfo.js';
import { cellCode, datesInRange, isMatchOS, matrixEmployees, matrixMarks, monthGroups, normalizeOSName } from '../../lib/matrix.js';
import { monthRangeWib } from '../../lib/requests.js';

const LABEL = 'text-xs font-bold text-slate-700';
const DATE = 'h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:outline-none';
const BTN_W = 'h-9 px-4 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center';
const wibDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

export default function MatrixTab({ session }) {
  const warehouse = session.warehouse;
  const can = (...k) => sessionCan(session, ...k);
  const range = useMemo(() => monthRangeWib(), []);
  const [f, setF] = useState(() => ({ start: range.first, end: range.last, os: 'ALL' }));
  const [applied, setApplied] = useState(() => ({ start: range.first, end: range.last, os: 'ALL', seq: 0 }));
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const tableRef = useRef(null);
  const copiedTimer = useRef(null);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  useEffect(() => {
    if (!applied.start || !applied.end) return undefined;
    const ctrl = new AbortController();
    api(`/api/reports/matrix?${new URLSearchParams({ start: applied.start, end: applied.end })}`, { signal: ctrl.signal })
      .then((d) => { setData(d); if (d.start !== applied.start || d.end !== applied.end) setF((x) => ({ ...x, start: d.start, end: d.end })); })
      .catch((err) => { if (err?.name !== 'AbortError') window.alert(err.message); });
    return () => ctrl.abort();
  }, [applied, warehouse]);

  const users = useMemo(() => data?.employees ?? [], [data]);
  const allEmps = useMemo(() => (data ? matrixEmployees(users, data.attendance) : []), [data, users]);
  const marks = useMemo(() => (data ? matrixMarks(users, data.attendance, data.leaves) : null), [data, users]);
  const dates = useMemo(() => (data ? datesInRange(data.start, data.end) : []), [data]);
  const groups = useMemo(() => monthGroups(dates), [dates]);
  const rows = useMemo(() => allEmps.filter((u) => isMatchOS(u.outsource, applied.os)), [allEmps, applied.os]);
  const osCounts = useMemo(() => {
    const c = { ADP: 0, Staffinc: 0, Internal: 0 };
    allEmps.forEach((u) => { c[normalizeOSName(u.outsource)] += 1; });
    return c;
  }, [allEmps]);

  const search = () => setApplied((a) => ({ start: f.start, end: f.end, os: f.os, seq: a.seq + 1 }));

  const copyMatrix = async () => {
    if (!can('perm_rep_copy_matrix')) { window.alert('Akses Ditolak: Anda tidak memiliki izin untuk menyalin data matriks ke clipboard.'); return; }
    if (!f.start || !f.end) { window.alert('Silakan tentukan rentang tanggal matriks terlebih dahulu.'); return; }
    const head = ['No', 'Nama Karyawan', 'NIK', 'Outsourcing', ...dates.map((d) => `${d.day} (${d.dayName})`), 'Total Hadir'];
    const lines = [head.join('\t')];
    rows.forEach((u, i) => {
      const cells = dates.map((d) => cellCode(marks, u, d.key));
      lines.push([i + 1, u.name, u.nik, u.outsource || 'Internal', ...cells, cells.filter((c) => c === '1').length].join('\t'));
    });
    const tsv = lines.join('\n');
    const ok = () => {
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
      window.alert('✅ Seluruh data matriks presensi berhasil disalin ke clipboard!\n\nAnda dapat langsung menempelkannya (Ctrl + V / Paste) ke Excel, Google Sheets, atau aplikasi chat.');
    };
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        const html = tableRef.current?.outerHTML;
        await navigator.clipboard.write([new window.ClipboardItem({ 'text/plain': new Blob([tsv], { type: 'text/plain' }), ...(html ? { 'text/html': new Blob([html], { type: 'text/html' }) } : {}) })]);
      } else {
        await navigator.clipboard.writeText(tsv);
      }
      ok();
    } catch {
      window.alert('Gagal menyalin matriks ke clipboard otomatis. Silakan gunakan tombol Download Excel.');
    }
  };

  const exportExcel = () => {
    if (!can('perm_rep_download_excel')) { window.alert('Akses Ditolak: Anda tidak memiliki izin untuk mengunduh laporan ke Excel.'); return; }
    if (!data) return;
    const row1 = ['No', 'Nama Karyawan', 'NIK', 'Outsourcing'];
    const merges = [0, 1, 2, 3].map((c) => ({ s: { r: 0, c }, e: { r: 1, c } }));
    let col = 4;
    groups.forEach((g) => {
      row1.push(g.name.toUpperCase(), ...Array(g.dates.length - 1).fill(''));
      if (g.dates.length > 1) merges.push({ s: { r: 0, c: col }, e: { r: 0, c: col + g.dates.length - 1 } });
      col += g.dates.length;
    });
    row1.push('Total Hadir (H)', 'Total Sakit (S)', 'Total Cuti (AL)', 'Total Hari Hadir');
    for (let s = 0; s < 4; s++) merges.push({ s: { r: 0, c: col + s }, e: { r: 1, c: col + s } });
    const row2 = ['', '', '', '', ...dates.map((d) => `${d.day} (${d.dayName})`), '', '', '', ''];
    const aoa = [row1, row2];
    // exportMatrixToExcel() legacy mencocokkan per nama / NIK / id (bukan indeks identitas tabel)
    const same = (r, u) => (r.userName && cleanStr(r.userName) === cleanStr(u.name)) || (r.userNik && r.userNik.toUpperCase() === (u.nik || '').toUpperCase()) || (r.userId && r.userId === u.id);
    rows.forEach((u, i) => {
      let h = 0; let s = 0; let al = 0;
      const row = [i + 1, u.name, u.nik, u.outsource || 'Internal'];
      dates.forEach((d) => {
        const att = data.attendance.find((a) => same(a, u) && (a.date === d.key || (a.checkInTime && wibDay(a.checkInTime) === d.key)));
        const lv = data.leaves.find((l) => same(l, u) && l.startDate <= d.key && l.endDate >= d.key);
        if (att) { h++; row.push(1); } else if (lv) {
          if (lv.type === 'sakit') { s++; row.push('S'); } else if (lv.type === 'izin') row.push(''); else { al++; row.push('AL'); }
        } else row.push('-');
      });
      row.push(h, s, al, h);
      aoa.push(row);
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = merges;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Matriks_${warehouse}`);
    const osTag = applied.os && applied.os !== 'ALL' ? `_${applied.os.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    XLSX.writeFile(wb, `Rekap_Absen_Matriks_${warehouse}${osTag}_${data.start}_sd_${data.end}.xlsx`);
  };

  const totalCols = 4 + dates.length;
  return (
    <div id="tab-content-matrix" className="space-y-4">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-2.5 flex items-center justify-between border-b border-slate-200/80 bg-slate-100/60">
            <div className="flex items-center gap-2"><span className="text-xs font-bold text-slate-800">Rentang Periode Matriks</span></div>
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition">
              <span className="card-toggle-text">{open ? 'Sembunyikan Filter' : 'Buka Filter'}</span>
            </button>
          </div>
          <div id="filter-body-matrix" className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3${open ? '' : ' hidden'}`}>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <label htmlFor="matrix-start-date" className={LABEL}>Dari Tanggal:</label>
                <input type="date" id="matrix-start-date" value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} className={DATE} />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="matrix-end-date" className={LABEL}>Sampai Tanggal:</label>
                <input type="date" id="matrix-end-date" value={f.end} onChange={(e) => setF((x) => ({ ...x, end: e.target.value }))} className={DATE} />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="matrix-filter-os" className={`${LABEL} whitespace-nowrap`}>Pilih OS / Vendor:</label>
                <select id="matrix-filter-os" value={f.os} onChange={(e) => setF((x) => ({ ...x, os: e.target.value }))} className="h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 min-w-[170px]">
                  <option value="ALL">{data ? `Semua OS / Vendor (${allEmps.length} Karyawan)` : 'Semua OS / Vendor'}</option>
                  {['ADP', 'Staffinc', 'Internal'].map((v) => <option key={v} value={v}>{data ? `${v} (${osCounts[v]} Karyawan)` : v}</option>)}
                </select>
              </div>
              <button type="button" onClick={search} className="h-9 px-5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">Cari Data</button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button type="button" onClick={copyMatrix} id="btn-copy-matrix" title="Salin seluruh tabel matriks ke clipboard (bisa langsung di-paste ke Excel / Spreadsheet)" className={`${copied ? 'h-9 px-4 bg-slate-900 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center' : BTN_W}${can('perm_rep_copy_matrix') ? '' : ' hidden'}`}>
                <span id="btn-copy-matrix-text">{copied ? 'Tersalin!' : 'Copy Matriks'}</span>
              </button>
              <button type="button" onClick={exportExcel} className="h-9 px-4 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">Download Matriks Excel</button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto custom-scroll border border-slate-300 rounded-2xl">
          <table id="table-matrix-display" ref={tableRef} className="w-full text-center text-xs border-separate border-spacing-0 border border-slate-300">
            <thead id="matrix-thead" className="bg-slate-100 text-slate-900 font-bold border-b border-slate-300">
              {data && (
                <>
                  <tr className="border-b border-slate-300">
                    <th rowSpan={2} className="matrix-col-no p-2 border-r border-b border-slate-300 text-slate-800 font-black text-center">No</th>
                    <th rowSpan={2} className="matrix-col-name p-2 border-r border-b border-slate-300 text-slate-800 font-black text-left">Nama Karyawan</th>
                    <th rowSpan={2} className="matrix-col-os p-2 border-r border-b border-slate-300 text-slate-800 font-black text-center">Outsourcing</th>
                    {groups.map((g, gi) => <th key={g.name} colSpan={g.dates.length} className={`p-2 border-r border-b border-slate-300 font-extrabold uppercase text-xs tracking-wider ${gi % 2 === 0 ? 'bg-slate-200 text-slate-900' : 'bg-slate-100 text-slate-800'}`}>{g.name}</th>)}
                    <th rowSpan={2} className="p-2 border-b border-slate-300 min-w-[90px] bg-slate-200 text-slate-900 font-black">Total Hadir</th>
                  </tr>
                  <tr className="border-b border-slate-300 text-[10px]">
                    {dates.map((d) => <th key={d.key} className="p-1 border-r border-b border-slate-300 min-w-[32px] font-bold bg-slate-100">{d.day}<br /><span className="font-normal text-[9px] text-slate-600">{d.dayName}</span></th>)}
                  </tr>
                </>
              )}
            </thead>
            <tbody id="matrix-tbody" className="divide-y divide-slate-200 bg-white font-mono font-bold">
              {data && rows.length === 0 && allEmps.length === 0 && (
                <tr><td colSpan={totalCols} className="p-8 text-center text-xs text-slate-500 bg-slate-50 font-medium">Belum ada data karyawan di Gudang {warehouse}. Silakan tambahkan data karyawan melalui menu Data Karyawan.</td></tr>
              )}
              {data && rows.length === 0 && allEmps.length > 0 && (
                <tr>
                  <td colSpan={totalCols} className="p-8 text-center text-xs text-slate-600 bg-slate-50 font-medium">
                    <div className="space-y-2">
                      <p>Tidak ditemukan karyawan dengan Vendor OS <b>&quot;{applied.os}&quot;</b> di Gudang {warehouse} (Tersedia {allEmps.length} karyawan di vendor lain).</p>
                      <div>
                        <button type="button" onClick={() => { setF((x) => ({ ...x, os: 'ALL' })); setApplied((a) => ({ ...a, os: 'ALL', seq: a.seq + 1 })); }} className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs inline-flex items-center">Tampilkan Semua Vendor ({allEmps.length} Karyawan)</button>
                      </div>
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((u, i) => {
                let total = 0;
                return (
                  <tr key={u.id || u.nik} className="group hover:bg-slate-50 transition border-b border-slate-200">
                    <td className="matrix-col-no p-2 border-r border-b border-slate-200 font-mono text-slate-500 font-bold text-center">{i + 1}</td>
                    <td className="matrix-col-name p-2 border-r border-b border-slate-200 text-left font-bold text-slate-900"><div className="truncate" title={u.name}>{u.name} {u.nik && <span className="text-[10px] text-slate-400 font-mono">({u.nik})</span>}</div></td>
                    <td className="matrix-col-os p-2 border-r border-b border-slate-200 text-center"><span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-800">{u.outsource || 'Internal'}</span></td>
                    {dates.map((d) => {
                      const c = cellCode(marks, u, d.key);
                      if (c === '1') { total += 1; return <td key={d.key} className="p-1 border-r border-b border-slate-200 font-black text-slate-900 bg-slate-50">1</td>; }
                      if (c === 'S' || c === 'AL') return <td key={d.key} className="p-1 border-r border-b border-slate-200 font-black text-slate-800 bg-slate-100">{c}</td>;
                      if (c === '') return <td key={d.key} className="p-1 border-r border-b border-slate-200" />;
                      return <td key={d.key} className="p-1 border-r border-b border-slate-200 text-slate-300 font-bold">-</td>;
                    })}
                    <td className="p-2 border-b border-slate-200 font-black text-slate-900 bg-slate-100">{total}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-700 pt-2 flex-wrap font-medium">
          <span className="font-bold">Keterangan:</span>
          <span className="inline-flex items-center gap-1 font-bold text-slate-900"><span className="w-5 h-5 bg-slate-100 rounded flex items-center justify-center font-black">1</span> Hadir</span>
          <span className="inline-flex items-center gap-1 font-bold text-slate-900"><span className="w-5 h-5 bg-slate-100 rounded flex items-center justify-center font-black">S</span> Sakit</span>
          <span className="inline-flex items-center gap-1 font-bold text-slate-900"><span className="w-5 h-5 bg-slate-100 rounded flex items-center justify-center font-black">AL</span> Cuti</span>
          <span className="inline-flex items-center gap-1 text-slate-400"><span className="w-5 h-5 bg-slate-100 rounded flex items-center justify-center">-</span> Libur</span>
        </div>
      </div>
    </div>
  );
}
