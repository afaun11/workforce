// Layar Input & Persetujuan Lembur — markup dari legacy/index.html (#view-overtime, baris 2598-2764); logika dari
// calculateOvertimeNominal(), renderOvertimeEmployeeGrid(), handleBatchOvertimeSubmit(), renderOvertimeTable(),
// updateOvertimeStatusAndLock() (aturan & nominal resmi di server).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { sessionCan } from '../lib/capability.js';
import { calculateOvertime, decide, monthRangeWib, rupiah, todayWib } from '../lib/requests.js';

const LABEL = 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1';
const FIELD = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold';
const FOCUS = ' focus:ring-2 focus:ring-slate-900 focus:outline-none';
const BTN_GRID = 'px-3 py-1 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-lg border border-slate-300 shadow-2xs transition';
const BTN_OK = 'px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[10px] font-bold shadow-xs transition';
const BTN_NO = 'px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-[10px] font-bold shadow-xs transition';
const FILTER_INPUT = 'h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:outline-none';
const DEFAULT_REASON = 'Menyelesaikan Orderan';
const isPending = (s) => s === 'pending' || s === 'pending_manager';

export default function OvertimeView({ session, intent }) {
  const warehouse = session.warehouse;
  const role = session.user.role;
  const perm = (k) => session.permissions?.[k] === true;
  const canSubmit = sessionCan(session, 'perm_submit_batch_ot') && !session.isScanner;
  const canApproveSpv = perm('perm_approve_ot_spv');
  const canApproveMgr = perm('perm_approve_ot_mgr');
  const canReject = perm('perm_reject_submission');
  const isAdmin = role === 'admin' || role === 'superadmin';

  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const [formToggled, setFormToggled] = useState(null); // null = belum pernah ditekan (teks awal "Sembunyikan Form")
  const [f, setF] = useState(() => ({ date: todayWib(), dayType: 'hari_kerja', startTime: '17:00', endTime: '22:00', reasonSel: DEFAULT_REASON, reasonManual: '' }));
  const [empSearch, setEmpSearch] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [alertText, setAlertText] = useState('');
  const [busy, setBusy] = useState(false);
  const manualRef = useRef(null);
  const range = useMemo(() => monthRangeWib(), []);
  const pendingIntent = intent?.type === 'overtime'; // dari kartu dashboard: status "Perlu Review", tanggal dikosongkan
  const [filter, setFilter] = useState(() => (pendingIntent ? { search: '', status: 'pending_all', start: '', end: '' } : { search: '', status: '', start: range.first, end: range.last }));
  // legacy: tanggal filter baru terbaca saat tabel dirender ulang (tombol Filter Data, ketik cari, ganti status)
  const [applied, setApplied] = useState(() => (pendingIntent ? { start: '', end: '' } : { start: range.first, end: range.last }));
  const tableRef = useRef(null);
  useEffect(() => {
    if (!pendingIntent) return undefined;
    const t = setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => clearTimeout(t);
  }, [pendingIntent]);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/overtime', { signal: ctrl.signal })
      .then(setData)
      .catch((err) => { if (err?.name !== 'AbortError') { setData((d) => d ?? { overtime: [], employees: [] }); window.alert(err.message); } });
    return () => ctrl.abort();
  }, [tick, warehouse]);

  // toggleOvertimeManualReason(): pilih "Lainnya" -> kolom manual muncul & difokuskan
  useEffect(() => { if (f.reasonSel === 'manual') manualRef.current?.focus(); }, [f.reasonSel]);

  const calc = calculateOvertime(f.dayType, f.startTime, f.endTime);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const gridEmployees = useMemo(() => {
    const q = empSearch.toLowerCase().trim();
    return (data?.employees ?? []).filter((u) => !q || u.name.toLowerCase().includes(q) || u.nik.toLowerCase().includes(q) || u.dept.toLowerCase().includes(q));
  }, [data, empSearch]);
  // legacy: grid dibuat ulang saat mencari -> semua centang hilang (yang terkirim = yang tercentang & terlihat)
  const onEmpSearch = (v) => { setEmpSearch(v); setPicked(new Set()); };
  const toggle = (nik) => setPicked((s) => { const n = new Set(s); if (n.has(nik)) n.delete(nik); else n.add(nik); return n; });
  const selectAll = (on) => setPicked(on ? new Set(gridEmployees.map((u) => u.nik)) : new Set());
  const count = picked.size;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (count === 0) { window.alert('Silakan pilih minimal 1 karyawan untuk diajukan lembur!'); return; }
    let reason = f.reasonSel;
    if (f.reasonSel === 'manual') {
      reason = f.reasonManual.trim();
      if (!reason) { window.alert('Silakan ketik alasan lembur manual terlebih dahulu!'); manualRef.current?.focus(); return; }
    }
    setBusy(true);
    try {
      const r = await api('/api/overtime', { method: 'POST', body: { date: f.date, dayType: f.dayType, startTime: f.startTime, endTime: f.endTime, reason, niks: [...picked] } });
      setF((x) => ({ ...x, reasonSel: DEFAULT_REASON, reasonManual: '' }));
      setPicked(new Set());
      setAlertText(`Pengajuan lembur (${reason}) untuk ${r.count} karyawan berhasil diajukan dan menunggu approval Supervisor! (Total Estimasi Upah: Rp ${rupiah(r.total)})`);
      reload();
    } catch (err) {
      window.alert(err.message);
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => {
    const q = filter.search.toLowerCase().trim();
    const st = filter.status;
    const pendingFilter = st === 'pending_all' || st === 'pending' || st === 'pending_manager';
    return (data?.overtime ?? [])
      .filter((o) => {
        const inDate = pendingFilter ? true : ((!applied.start || o.date >= applied.start) && (!applied.end || o.date <= applied.end));
        const inSearch = !q || o.userName?.toLowerCase().includes(q) || o.userNik?.toLowerCase().includes(q) || o.dept?.toLowerCase().includes(q);
        const inStatus = st === 'pending_all' ? isPending(o.status) : (st ? o.status === st : true);
        return inDate && inSearch && inStatus;
      })
      .sort((a, b) => {
        const pa = isPending(a.status); const pb = isPending(b.status);
        if (pa && !pb) return -1;
        if (!pa && pb) return 1;
        return (b.date || '').localeCompare(a.date || '');
      });
  }, [data, filter.search, filter.status, applied]);
  const applyDates = () => setApplied({ start: filter.start, end: filter.end });
  const setFilterLive = (k) => (e) => { const v = e.target.value; setFilter((x) => ({ ...x, [k]: v })); applyDates(); };
  const setFilterDate = (k) => (e) => { const v = e.target.value; setFilter((x) => ({ ...x, [k]: v })); };
  const act = (id, action) => decide('overtime', id, action, reload);

  const statusBadge = (s) => {
    if (s === 'approved') return <span className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-slate-900 text-white border border-slate-900">DISETUJUI</span>;
    if (s === 'rejected') return <span className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-300">DITOLAK</span>;
    if (s === 'pending_manager') return <span className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">MENUNGGU MANAGER</span>;
    return <span className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-slate-200 text-slate-800 border border-slate-300">MENUNGGU SPV</span>;
  };
  const actionCell = (ot) => {
    const pending = ot.status === 'pending';
    const locked = `Terkunci (${ot.status.toUpperCase()})`;
    if (canApproveMgr) {
      if (!isPending(ot.status)) return <span className="text-[10px] font-bold text-slate-400 italic">{locked}</span>;
      return (
        <div className="flex items-center justify-center gap-1.5">
          <button type="button" onClick={() => act(ot.id, 'approved')} className={BTN_OK} title={pending ? 'Setujui Langsung oleh Manager' : 'Setujui Final'}>{pending ? 'Setujui Langsung' : 'Setujui Final'}</button>
          {canReject && <button type="button" onClick={() => act(ot.id, 'rejected')} className={BTN_NO}>Tolak</button>}
        </div>
      );
    }
    if (canApproveSpv) {
      if (!pending) return <span className="text-[10px] font-bold text-slate-400 italic">{ot.status === 'pending_manager' ? 'Menunggu Manager' : locked}</span>;
      return (
        <div className="flex items-center justify-center gap-1.5">
          <button type="button" onClick={() => act(ot.id, 'approve_spv')} className={BTN_OK}>Setujui (ke Manager)</button>
          {canReject && <button type="button" onClick={() => act(ot.id, 'rejected')} className={BTN_NO}>Tolak</button>}
        </div>
      );
    }
    if (isAdmin) {
      const cls = pending ? 'bg-slate-100 text-slate-700 border border-slate-200' : (ot.status === 'pending_manager' ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'text-slate-400 italic');
      return <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${cls}`}>{pending ? 'Menunggu SPV' : (ot.status === 'pending_manager' ? 'Menunggu Manager' : locked)}</span>;
    }
    return <span className="text-[10px] text-slate-400">-</span>;
  };

  const formHidden = formToggled === true;
  const toggleLabel = formToggled === null ? 'Sembunyikan Form' : (formHidden ? 'Buka Filter' : 'Sembunyikan Filter'); // teks toggleFilterCard() legacy

  return (
    <div id="view-overtime" className="view-panel space-y-6">
      <div>
        <h2 className="text-xl font-black text-slate-900 tracking-tight">
          Input &amp; Persetujuan Lembur (<span id="ot-wh-label" className="text-slate-900 font-black">Gudang {warehouse}</span>)
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">Pilih karyawan secara massal (grid), hitung upah otomatis (Hari Kerja Rp 125.000 / Hari Libur Rp 120.000), &amp; approval supervisor</p>
      </div>

      <div id="ot-alert" role="status" className={alertText ? 'p-4 rounded-2xl text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300' : 'hidden p-4 rounded-2xl text-xs font-bold shadow-xs'}>{alertText}</div>

      <div id="card-overtime-form" className={`bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden${canSubmit ? '' : ' hidden'}`}>
        <div className="p-5 flex items-center justify-between border-b border-slate-100 bg-slate-50/50 flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <h3 className="font-extrabold text-sm text-slate-900">Form Penugasan Lembur Karyawan</h3>
            <div id="ot-calc-summary-badge" className="px-2.5 py-0.5 bg-slate-100 text-slate-800 border border-slate-200 rounded-lg text-[11px] font-extrabold">
              Estimasi: Rp {rupiah(calc.nominal)} / orang ({calc.totalHours} Jam Total, {calc.effectiveHours} Jam Kerja)
            </div>
          </div>
          <button type="button" onClick={() => setFormToggled(!formHidden)} aria-expanded={!formHidden} className="inline-flex items-center text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition">
            <span className="card-toggle-text">{toggleLabel}</span>
          </button>
        </div>

        <div id="form-body-overtime" className={`p-6 space-y-5${formHidden ? ' hidden' : ''}`}>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div>
                <label htmlFor="ot-date" className={LABEL}>Tanggal Lembur *</label>
                <input type="date" id="ot-date" required value={f.date} onChange={set('date')} className={FIELD + FOCUS} />
              </div>
              <div>
                <label htmlFor="ot-day-type" className={LABEL}>Kategori Hari *</label>
                <select id="ot-day-type" value={f.dayType} onChange={set('dayType')} className={FIELD + FOCUS}>
                  <option value="hari_kerja">Hari Kerja (5 Jam Total = 4 Jam Kerja / Rp 125.000)</option>
                  <option value="hari_libur">Hari Libur (Flat Rp 120.000)</option>
                </select>
              </div>
              <div>
                <label htmlFor="ot-start" className={LABEL}>Jam Mulai *</label>
                <input type="time" id="ot-start" required value={f.startTime} onChange={set('startTime')} className={`${FIELD} font-mono`} />
              </div>
              <div>
                <label htmlFor="ot-end" className={LABEL}>Jam Selesai *</label>
                <input type="time" id="ot-end" required value={f.endTime} onChange={set('endTime')} className={`${FIELD} font-mono`} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => selectAll(true)} className={BTN_GRID}>Pilih Semua</button>
                  <button type="button" onClick={() => selectAll(false)} className={BTN_GRID}>Batal Semua</button>
                </div>
                <div className="flex-1 min-w-[200px] max-w-xs">
                  <input type="text" id="ot-emp-search" value={empSearch} onChange={(e) => onEmpSearch(e.target.value)} maxLength={80} placeholder="Cari nama / NIK karyawan..." aria-label="Cari karyawan lembur" className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none" />
                </div>
                <span id="ot-selected-count-badge" className={count > 0 ? 'text-xs font-bold text-amber-900 bg-amber-200 px-3 py-1 rounded-lg border border-amber-300' : 'text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg border'}>
                  {count} dipilih
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 max-h-56 overflow-y-auto custom-scroll">
                <div id="ot-employee-checkbox-grid" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {data && gridEmployees.length === 0 && <div className="col-span-full p-4 text-center text-xs text-slate-400">Tidak ada karyawan yang cocok dengan pencarian.</div>}
                  {gridEmployees.map((u) => (
                    <label key={u.nik} className="cursor-pointer p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition flex items-center justify-between gap-2 text-xs select-none shadow-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <input type="checkbox" name="ot-emp-check" value={u.nik} checked={picked.has(u.nik)} onChange={() => toggle(u.nik)} className="w-4 h-4 rounded text-slate-900 focus:ring-slate-900 border-slate-300 cursor-pointer" />
                        <div className="min-w-0">
                          <span className="font-extrabold text-slate-900 block truncate text-[11px]">{u.name}</span>
                          <span className="text-[10px] font-mono text-slate-400 block">{u.nik} &bull; {u.dept} &bull; <b className="text-slate-700">{u.outsource}</b></span>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">{u.outsource}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label htmlFor="ot-reason-select" className={LABEL}>Alasan Lembur *</label>
                  <select id="ot-reason-select" value={f.reasonSel} onChange={(e) => setF((x) => ({ ...x, reasonSel: e.target.value, reasonManual: e.target.value === 'manual' ? x.reasonManual : '' }))} className={`w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold${FOCUS}`}>
                    <option value="Menyelesaikan Orderan">Menyelesaikan Orderan</option>
                    <option value="Stok Opname">Stok Opname</option>
                    <option value="manual">Lainnya (Isi Manual)</option>
                  </select>
                </div>
                <div id="ot-manual-reason-box" className={f.reasonSel === 'manual' ? '' : 'hidden'}>
                  <label htmlFor="ot-reason-manual" className={LABEL}>Tulis Alasan Manual *</label>
                  <input type="text" id="ot-reason-manual" ref={manualRef} value={f.reasonManual} onChange={set('reasonManual')} maxLength={200} placeholder="Tuliskan alasan lembur..." className={`w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs${FOCUS}`} />
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button type="submit" disabled={busy} className="w-full sm:w-auto px-8 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl transition shadow-xs inline-flex items-center justify-center">
                  Ajukan Lembur (Menunggu Approval Supervisor)
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      <div ref={tableRef} className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap flex-1">
            <div className="flex items-center gap-2">
              <label htmlFor="ot-filter-search" className="text-xs font-bold text-slate-700">Cari:</label>
              <input type="text" id="ot-filter-search" value={filter.search} onChange={setFilterLive('search')} maxLength={80} placeholder="Cari nama / NIK..." className={`${FILTER_INPUT} min-w-[170px]`} />
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="ot-filter-status" className="text-xs font-bold text-slate-700">Status:</label>
              <select id="ot-filter-status" value={filter.status} onChange={setFilterLive('status')} className={FILTER_INPUT}>
                <option value="">Semua Status</option>
                <option value="pending_all">Perlu Review (Pending)</option>
                <option value="pending">Menunggu SPV</option>
                <option value="pending_manager">Menunggu Manager</option>
                <option value="approved">Disetujui</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="ot-filter-start" className="text-xs font-bold text-slate-700">Dari Tanggal:</label>
              <input type="date" id="ot-filter-start" value={filter.start} onChange={setFilterDate('start')} className={FILTER_INPUT} />
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="ot-filter-end" className="text-xs font-bold text-slate-700">Sampai Tanggal:</label>
              <input type="date" id="ot-filter-end" value={filter.end} onChange={setFilterDate('end')} className={FILTER_INPUT} />
            </div>
            <button type="button" onClick={applyDates} className="h-9 px-5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center">
              Filter Data
            </button>
          </div>
          <span id="ot-total-badge" className="h-9 px-3.5 bg-white text-slate-800 border border-slate-300 rounded-xl text-xs font-bold inline-flex items-center shadow-2xs">
            {data ? `Total: ${rows.length} Data Lembur (${warehouse})` : 'Total: 0 Data Lembur'}
          </span>
        </div>

        <div className="overflow-x-auto custom-scroll border border-slate-200 rounded-2xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 text-slate-700 font-extrabold uppercase border-b border-slate-200">
              <tr>
                {['No', 'Tanggal', 'NIK', 'Nama Karyawan', 'Outsourcing', 'Departemen', 'Kategori', 'Jam Lembur', 'Jam Efektif', 'Upah Lembur', 'Alasan', 'Status'].map((h) => (
                  <th key={h} className="p-3.5 border-r border-slate-200">{h}</th>
                ))}
                <th className="p-3.5 text-center min-w-[140px]">Aksi Persetujuan</th>
              </tr>
            </thead>
            <tbody id="ot-table-body" className="divide-y divide-slate-100">
              {data && rows.length === 0 && (
                <tr><td colSpan={13} className="p-6 text-center text-slate-400">Belum ada data lembur pada filter ini di Gudang {warehouse}.</td></tr>
              )}
              {rows.map((ot, idx) => (
                <tr key={ot.id} className="hover:bg-slate-50 transition border-b border-slate-100">
                  <td className="p-3 border-r border-slate-100 font-mono text-slate-500 font-bold">{idx + 1}</td>
                  <td className="p-3 border-r border-slate-100 font-bold text-slate-900">{ot.date}</td>
                  <td className="p-3 border-r border-slate-100 font-mono text-slate-700">{ot.userNik}</td>
                  <td className="p-3 border-r border-slate-100 font-bold text-slate-900">{ot.userName}</td>
                  <td className="p-3 border-r border-slate-100"><span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800">{ot.outsource}</span></td>
                  <td className="p-3 border-r border-slate-100 uppercase font-mono text-[11px] text-slate-600">{ot.dept}</td>
                  <td className="p-3 border-r border-slate-100 font-medium text-slate-700">{ot.dayType === 'hari_libur' ? <span className="text-slate-900 font-bold">Hari Libur</span> : 'Hari Kerja'}</td>
                  <td className="p-3 border-r border-slate-100 font-mono font-bold">{ot.startTime} - {ot.endTime}<br /><span className="font-normal text-[10px] text-slate-500">({ot.totalHours} Jam)</span></td>
                  <td className="p-3 border-r border-slate-100 font-mono font-bold text-slate-800">{ot.effectiveHours} Jam</td>
                  <td className="p-3 border-r border-slate-100 font-mono font-black text-slate-900">Rp {rupiah(ot.nominal)}</td>
                  <td className="p-3 border-r border-slate-100 text-slate-600 max-w-xs truncate">{ot.reason}</td>
                  <td className="p-3 border-r border-slate-100 text-center">{statusBadge(ot.status)}</td>
                  <td className="p-3 text-center">{actionCell(ot)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
