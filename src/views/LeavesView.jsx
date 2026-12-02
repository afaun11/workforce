// Layar Form Pengajuan Sakit/Cuti — markup dari legacy/index.html (#view-leaves, baris 1939-2029); logika dari
// filterLeaveEmployeeDropdown(), handleLeaveSubmit(), renderLeavesTable(), updateLeaveStatus() (aturan di server).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { sessionCan } from '../lib/capability.js';
import { decide, todayWib } from '../lib/requests.js';

const INPUT = 'w-full h-9 px-3 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none';
const LABEL = 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1';
const TAB_ON = 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-900 text-white shadow-2xs transition';
const TAB_OFF = 'px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:text-slate-900 transition';
const TABS = [['all', 'Semua'], ['cuti', 'Cuti'], ['sakit', 'Sakit'], ['pending', 'Perlu Review']];
const BTN_OK = 'px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[10px] font-bold shadow-xs transition';
const BTN_NO = 'px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-[10px] font-bold shadow-xs transition';
const TYPE_BADGE = 'px-2.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800 border border-slate-200 uppercase';
const isPending = (s) => s === 'pending' || s === 'pending_manager';

/** filterLeaveEmployeeDropdown(): opsi + pilihan yang dipertahankan / diri sendiri / satu-satunya hasil cari. */
function leaveOptions(employees, query, currentVal, selfNik) {
  const q = query.toLowerCase().trim();
  const filtered = employees.filter((u) => !q || u.name.toLowerCase().includes(q) || u.nik.toLowerCase().includes(q) || u.dept.toLowerCase().includes(q));
  if (filtered.length === 0) return { options: [{ value: '', label: '-- Karyawan tidak ditemukan --' }], value: '' };
  const hasCurrent = !!currentVal && filtered.some((u) => u.nik === currentVal);
  const hasSelf = !currentVal && !!selfNik && filtered.some((u) => u.nik === selfNik);
  const options = [];
  if (filtered.length > 1 || (!hasCurrent && !hasSelf)) options.push({ value: '', label: `-- Pilih Karyawan (${filtered.length}) --` });
  filtered.forEach((u) => options.push({ value: u.nik, label: `${u.name} (${u.nik}) - ${(u.dept || 'STAFF').trim().toUpperCase()}` }));
  let value = '';
  if (hasCurrent) value = currentVal;
  else if (hasSelf) value = selfNik;
  else if (q && filtered.length === 1) value = filtered[0].nik;
  return { options, value };
}

export default function LeavesView({ session, intent }) {
  const warehouse = session.warehouse;
  const role = session.user.role;
  const perm = (k) => session.permissions?.[k] === true;
  const canSubmit = sessionCan(session, 'perm_submit_leave_staff') && !session.isScanner;
  const canApproveSpv = perm('perm_approve_leave_spv');
  const canApproveMgr = perm('perm_approve_leave_mgr');
  const canReject = perm('perm_reject_submission');
  const isAdmin = role === 'admin' || role === 'superadmin';

  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const [tab, setTab] = useState(intent?.type === 'cuti' || intent?.type === 'sakit' ? intent.type : 'all');
  const tableRef = useRef(null);
  useEffect(() => {
    if (!intent) return undefined;
    const t = setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => clearTimeout(t);
  }, [intent]);
  const [search, setSearch] = useState('');
  const [empQuery, setEmpQuery] = useState('');
  const [empNik, setEmpNik] = useState(null); // null = belum dipilih (pakai aturan default)
  const [form, setForm] = useState(() => ({ type: 'sakit', startDate: todayWib(), endDate: todayWib(), reason: '' }));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/leaves', { signal: ctrl.signal })
      .then(setData)
      .catch((err) => { if (err?.name !== 'AbortError') { setData((d) => d ?? { leaves: [], employees: [] }); window.alert(err.message); } });
    return () => ctrl.abort();
  }, [tick, warehouse]);

  const employees = useMemo(() => data?.employees ?? [], [data]);
  const dd = useMemo(() => leaveOptions(employees, empQuery, empNik ?? '', session.user.nik), [employees, empQuery, empNik, session.user.nik]);
  const onEmpQuery = (q) => {
    setEmpQuery(q);
    setEmpNik(leaveOptions(employees, q, dd.value, session.user.nik).value);
  };

  const rows = useMemo(() => {
    const q = search.toLowerCase().trim();
    return (data?.leaves ?? [])
      .filter((lv) => {
        if (q && !(lv.userName?.toLowerCase().includes(q) || lv.userNik?.toLowerCase().includes(q) || lv.reason?.toLowerCase().includes(q))) return false;
        if (tab === 'cuti') return lv.type === 'cuti';
        if (tab === 'sakit') return lv.type === 'sakit';
        if (tab === 'pending') return isPending(lv.status);
        return true;
      })
      .sort((a, b) => {
        const pa = isPending(a.status); const pb = isPending(b.status);
        if (pa && !pb) return -1;
        if (!pa && pb) return 1;
        return (b.startDate || '').localeCompare(a.startDate || '');
      });
  }, [data, search, tab]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api('/api/leaves', { method: 'POST', body: { nik: dd.value, ...form, reason: form.reason.trim() } });
      setForm((f) => ({ ...f, reason: '' })); // legacy: hanya alasan yang dikosongkan, tanpa pesan
      reload();
    } catch (err) {
      window.alert(err.message);
    } finally {
      setBusy(false);
    }
  };
  const act = (id, action) => decide('leaves', id, action, reload);

  const actionCell = (lv) => {
    if (canApproveMgr) {
      if (!isPending(lv.status)) return <span className="text-[10px] font-bold text-slate-400 italic">{lv.status.toUpperCase()}</span>;
      const direct = lv.status === 'pending';
      return (
        <div className="flex items-center justify-end gap-1.5">
          <button type="button" onClick={() => act(lv.id, 'approved')} className={BTN_OK} title={direct ? 'Setujui Langsung oleh Manager' : 'Setujui Final'}>{direct ? 'Setujui Langsung' : 'Setujui Final'}</button>
          {canReject && <button type="button" onClick={() => act(lv.id, 'rejected')} className={BTN_NO}>Tolak</button>}
        </div>
      );
    }
    if (canApproveSpv) {
      if (lv.status !== 'pending') return <span className="text-[10px] font-bold text-slate-400 italic">{lv.status === 'pending_manager' ? 'Menunggu Manager' : lv.status.toUpperCase()}</span>;
      return (
        <div className="flex items-center justify-end gap-1.5">
          <button type="button" onClick={() => act(lv.id, 'approve_spv')} className={BTN_OK}>Setujui (ke Manager)</button>
          {canReject && <button type="button" onClick={() => act(lv.id, 'rejected')} className={BTN_NO}>Tolak</button>}
        </div>
      );
    }
    if (isAdmin) {
      const cls = lv.status === 'pending' ? 'bg-slate-100 text-slate-700 border border-slate-200' : (lv.status === 'pending_manager' ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'text-slate-400 italic');
      return <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${cls}`}>{lv.status === 'pending' ? 'Menunggu SPV' : (lv.status === 'pending_manager' ? 'Menunggu Manager' : lv.status.toUpperCase())}</span>;
    }
    return <span className="text-[10px] text-slate-400">-</span>;
  };

  const statusBadge = (s) => {
    if (s === 'approved') return <span className="px-2.5 py-0.5 rounded text-[10px] font-extrabold bg-slate-900 text-white">DISETUJUI</span>;
    if (s === 'rejected') return <span className="px-2.5 py-0.5 rounded text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-300">DITOLAK</span>;
    if (s === 'pending_manager') return <span className="px-2.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">MENUNGGU MANAGER</span>;
    return <span className="px-2.5 py-0.5 rounded text-[10px] font-extrabold bg-slate-200 text-slate-800 border border-slate-300">MENUNGGU SPV</span>;
  };

  return (
    <div id="view-leaves" className="view-panel space-y-6">
      <div>
        <h2 className="text-xl font-black text-slate-900 tracking-tight">
          Form Pengajuan (<span id="leave-wh-label" className="text-slate-900 font-black">Gudang {warehouse}</span>)
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">Pengajuan Sakit atau Cuti. Data yang disetujui otomatis tercatat pada Rekap Absen &amp; Matriks</p>
      </div>

      {/* legacy: #leave-alert tidak pernah ditampilkan setelah kirim (tetap hidden) */}
      <div id="leave-alert" className="hidden p-4 rounded-2xl text-xs font-bold shadow-xs" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div id="card-leave-form" className={`lg:col-span-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4 shadow-xs${canSubmit ? '' : ' hidden'}`}>
          <h3 className="font-extrabold text-sm text-slate-900">Buat Pengajuan Baru</h3>
          <form onSubmit={submit} className="space-y-3.5">
            <div>
              <label htmlFor="leave-employee" className={LABEL}>Nama Karyawan *</label>
              <input type="text" id="leave-emp-search-input" value={empQuery} onChange={(e) => onEmpQuery(e.target.value)} placeholder="Cari nama / NIK karyawan..." maxLength={80} className={`${INPUT} mb-1.5 font-semibold`} />
              <select id="leave-employee" required value={dd.value} onChange={(e) => setEmpNik(e.target.value)} className={`${INPUT} font-bold`}>
                {dd.options.map((o) => <option key={o.value || '_ph'} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="leave-type" className={LABEL}>Jenis Ketidakhadiran *</label>
              <select id="leave-type" required value={form.type} onChange={set('type')} className={`${INPUT} font-bold`}>
                <option value="sakit">Sakit</option>
                <option value="cuti">Cuti</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="leave-start-date" className={LABEL}>Dari Tanggal *</label>
                <input type="date" id="leave-start-date" required value={form.startDate} onChange={set('startDate')} className={`${INPUT} font-semibold`} />
              </div>
              <div>
                <label htmlFor="leave-end-date" className={LABEL}>Sampai Tanggal *</label>
                <input type="date" id="leave-end-date" required value={form.endDate} onChange={set('endDate')} className={`${INPUT} font-semibold`} />
              </div>
            </div>
            <div>
              <label htmlFor="leave-reason" className={LABEL}>Alasan / Keterangan *</label>
              <textarea id="leave-reason" required rows={3} maxLength={500} value={form.reason} onChange={set('reason')} placeholder="Masukkan alasan pengajuan" className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-slate-900 focus:outline-none" />
            </div>
            <button type="submit" disabled={busy} className="w-full h-10 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl transition shadow-xs inline-flex items-center justify-center">
              Kirim Pengajuan
            </button>
          </form>
        </div>

        {/* legacy: applyRolePermissions menambah lg:col-span-7 / lg:col-span-12 di samping lg:col-span-8; di Tailwind CDN kelas
            yang ditambahkan belakangan menang (lebar 7 / 12 kolom). Build biasa mengurutkan per angka, jadi pasang kelas efektifnya saja. */}
        <div id="card-leave-table" ref={tableRef} className={`${canSubmit ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 overflow-hidden flex flex-col shadow-xs`}>
          <div className="space-y-3 mb-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="font-extrabold text-sm text-slate-900">Daftar Riwayat Sakit / Cuti</h3>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs shrink-0 flex-wrap">
                {TABS.map(([k, label]) => (
                  <button key={k} type="button" id={`btn-leave-tab-${k}`} onClick={() => setTab(k)} className={tab === k ? TAB_ON : TAB_OFF}>{label}</button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <input type="text" id="leave-table-search" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={80} placeholder="Cari nama / NIK / alasan pengajuan..." className="w-full sm:w-72 h-9 px-3 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-slate-900 focus:outline-none" />
            </div>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-100">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 text-[11px] font-bold uppercase tracking-wide border-b border-slate-200">
                <tr>
                  <th className="px-2.5 py-2.5">Karyawan</th>
                  <th className="px-2.5 py-2.5">Outsourcing</th>
                  <th className="px-2.5 py-2.5">Jenis</th>
                  <th className="px-2.5 py-2.5 whitespace-nowrap">Tanggal</th>
                  <th className="px-2.5 py-2.5">Keterangan</th>
                  <th className="px-2.5 py-2.5">Status</th>
                  <th className="px-2.5 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody id="leave-table-body" className="divide-y divide-slate-100">
                {data && rows.length === 0 && (
                  <tr><td colSpan={7} className="p-6 text-center text-slate-400">Belum ada pengajuan izin/sakit/cuti{tab !== 'all' ? ` (Kategori: ${tab.toUpperCase()})` : ''} di Gudang {warehouse}.</td></tr>
                )}
                {rows.map((lv) => (
                  <tr key={lv.id} className="hover:bg-slate-50 transition border-b border-slate-100">
                    <td className="px-2.5 py-2.5 font-bold leading-tight">{lv.userName}<br /><span className="font-mono text-[10px] font-normal text-slate-400">{lv.userNik}</span></td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap"><span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-800">{lv.outsource}</span></td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap"><span className={TYPE_BADGE}>{lv.type === 'sakit' ? 'Sakit' : lv.type === 'izin' ? 'Izin' : 'Cuti'}</span></td>
                    <td className="px-2.5 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap tabular-nums">{lv.startDate}<br /><span className="text-[10px] text-slate-400">s/d {lv.endDate}</span></td>
                    <td className="px-2.5 py-2.5 text-slate-600 max-w-[150px] truncate" title={lv.reason || ''}>{lv.reason}</td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">{statusBadge(lv.status)}</td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap">{actionCell(lv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
