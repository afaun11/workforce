// Layar Manajemen Hak Akses — markup dari legacy/index.html (#view-permissions, baris 3333-3468); logika dari
// populatePermissionAccountDropdown(), filterPermissionAccountOptions(), renderPermissionEditor(), togglePermissionItem(),
// toggleMultiWarehouseInPermissions(), applyPermissionPreset(), saveUserPermissions(). Aturan simpan dicek di server.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Check, CheckCircle, Contact, FilePlus, Lock, Save, Search, Settings, Shield, ShieldAlert, ShieldCheck, UserCheck, Users, Warehouse, X, Zap } from 'lucide-react';
import { api } from '../lib/api.js';
import { useSession } from '../context/SessionContext.jsx';

const ICONS = { 'bar-chart-3': BarChart3, 'check-circle': CheckCircle, contact: Contact, 'file-plus': FilePlus, settings: Settings, users: Users, warehouse: Warehouse };
const BTN_BASE = 'flex-1 py-1.5 px-2 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1 shadow-2xs';
const PRESETS = [
  ['allow_all', '🟢 Izinkan Semua', 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'],
  ['deny_all', '🔴 Tolak Semua', 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'],
  ['supervisor', 'Preset Supervisor', 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-300'],
  ['manager', 'Preset Manager', 'bg-purple-50 hover:bg-purple-100 text-purple-800 border-purple-300'],
  ['default_role', '🔄 Reset Default Role', 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300'],
];
const optionLabel = (a) => `[Gudang ${a.warehouse}] ${a.name} (NIK: ${a.nik}) - ${(a.role || 'staff').toUpperCase()} [${a.dept || '-'}]`;

export default function PermissionsView({ session }) {
  const { refreshSession } = useSession();
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState('');
  const [values, setValues] = useState(null); // currentEditingPermissions
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/permissions/accounts', { signal: ctrl.signal })
      .then((d) => {
        setData(d);
        const keep = d.accounts.find((a) => a.id === selectedId) || d.accounts.find((a) => a.nik === session.user.nik) || d.accounts[0];
        setSelectedId(keep?.id ?? null);
        setValues(keep ? { ...keep.values } : null);
      })
      .catch((err) => { if (err?.name !== 'AbortError') window.alert(err.message); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectedId hanya dibaca untuk mempertahankan pilihan saat muat ulang
  }, [tick, session.warehouse, session.user.nik]);

  const accounts = useMemo(() => data?.accounts ?? [], [data]);
  const user = accounts.find((a) => a.id === selectedId) || null;
  const visible = useMemo(() => {
    const q = query.toLowerCase().trim();
    return accounts.filter((a) => !q || optionLabel(a).toLowerCase().includes(q) || `${a.warehouse}__${a.nik}`.toLowerCase().includes(q));
  }, [accounts, query]);

  const select = (id) => { const a = accounts.find((x) => x.id === id); setSelectedId(id); setValues(a ? { ...a.values } : null); };
  const onSearch = (q) => {
    setQuery(q);
    const ql = q.toLowerCase().trim();
    const first = ql && accounts.find((a) => optionLabel(a).toLowerCase().includes(ql) || `${a.warehouse}__${a.nik}`.toLowerCase().includes(ql));
    if (first) select(first.id); // legacy: pilihan pertama yang cocok langsung dibuka
  };
  const toggle = (key, state) => setValues((v) => ({ ...v, [key]: state }));
  const toggleMulti = () => setValues((v) => {
    const next = !v.perm_wh_switch;
    return { ...v, perm_wh_switch: next, perm_wh_mbi: next || user.warehouse === 'MBI', perm_wh_mai: next || user.warehouse === 'MAI' };
  });
  const preset = (type) => {
    if (!user) return;
    if (type === 'allow_all' || type === 'deny_all') setValues((v) => Object.fromEntries(Object.keys(v).map((k) => [k, type === 'allow_all'])));
    else setValues({ ...user.presets[type] });
  };
  const save = async () => {
    const isAdmin = session.user.role === 'admin' || session.user.role === 'superadmin';
    if (!isAdmin && session.permissions?.perm_sys_manage_permissions !== true) { window.alert('Akses Ditolak: Anda tidak memiliki wewenang untuk menyimpan pengaturan hak akses akun.'); return; }
    if (!user) { window.alert('Silakan pilih akun terlebih dahulu.'); return; }
    setBusy(true);
    try {
      const r = await api(`/api/permissions/${encodeURIComponent(user.id)}`, { method: 'PUT', body: { permissions: values } });
      if (user.nik === session.user.nik) await refreshSession();
      reload();
      window.alert(`✅ Hak akses akun ${r.name} (${r.nik}) berhasil disimpan dan langsung aktif.${r.newAccount ? '\n\nAkun ini memakai kata sandi awal sistem dan wajib menggantinya saat login pertama.' : ''}`);
    } catch (err) { window.alert(err.message); } finally { setBusy(false); }
  };

  const multi = !!values?.perm_wh_switch;
  return (
    <div id="view-permissions" className="view-panel space-y-6">
      <div className="bg-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6 border border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-300 text-xs font-bold border border-slate-700 inline-flex items-center shadow-2xs">
              <ShieldCheck className="w-3.5 h-3.5 mr-1 text-teal-400" aria-hidden="true" /> Kontrol Hak Akses Akun
            </span>
          </div>
          <h2 className="text-2xl font-black tracking-tight text-white">Manajemen Hak Akses Sistem</h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">Tentukan secara detail fitur dan kewenangan apa saja yang boleh diakses atau ditolak untuk setiap akun (Admin, Manager, Supervisor, Coordinator, dan Karyawan) tanpa perlu mengubah kode sumber.</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button type="button" onClick={save} disabled={busy} id="btn-save-perm-top" className="px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-black text-xs shadow-lg transition flex items-center gap-2 cursor-pointer active:scale-95">
            <Save className="w-4 h-4" aria-hidden="true" /><span>Simpan Hak Akses</span>
          </button>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2"><UserCheck className="w-5 h-5 text-slate-700" aria-hidden="true" />Pilih Akun yang Ingin Diatur Izinnya</h3>
            <p className="text-xs text-slate-500 mt-0.5">Pilih akun dari daftar nama &amp; NIK di bawah ini untuk menampilkan serta mengubah hak aksesnya.</p>
          </div>
          <div className="w-full md:w-72">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input type="text" id="perm-user-search-input" value={query} maxLength={80} onChange={(e) => onSearch(e.target.value)} placeholder="Ketik NIK atau nama akun..." aria-label="Cari akun" className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 space-y-2">
            <label htmlFor="perm-account-select" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Daftar Akun Login Manajemen (Supervisor, Coordinator, Manager &amp; Admin):</label>
            <select id="perm-account-select" value={selectedId ?? ''} onChange={(e) => select(e.target.value)} className="w-full bg-slate-50 hover:bg-white border-2 border-slate-200 focus:border-slate-900 rounded-2xl p-3.5 text-xs font-bold text-slate-900 focus:outline-none transition cursor-pointer shadow-2xs">
              {data && accounts.length === 0 && <option value="">-- Tidak ada akun manajemen (Supervisor/Coordinator/Admin/Manager) --</option>}
              {accounts.map((a) => <option key={a.id} value={a.id} hidden={!visible.includes(a)}>{optionLabel(a)}</option>)}
            </select>
          </div>
          <div id="perm-selected-user-card" className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase text-slate-400">Akun Terpilih</span>
              <span id="perm-user-badge-wh" className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-900 text-white">Gudang {user?.warehouse ?? session.warehouse}</span>
            </div>
            <div>
              <h4 id="perm-user-name-display" className="font-extrabold text-sm text-slate-900 truncate">{user?.name ?? '-'}</h4>
              <p id="perm-user-meta-display" className="text-[11px] font-mono text-slate-500 mt-0.5">{user ? `NIK: ${user.nik} • Bagian: ${user.dept || '-'} • Outsource: ${user.outsource || 'Internal'}` : 'NIK: - • Bagian: -'}</p>
            </div>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px]">
              <span className="text-slate-600 font-semibold">Status Role:</span>
              <span id="perm-user-role-display" className={user && (user.role === 'admin' || user.role === 'supervisor') ? 'font-black text-teal-700 uppercase' : 'font-black text-slate-900 uppercase'}>{(user?.role || 'STAFF').toUpperCase()}</span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px]">
              <div className="space-y-0.5">
                <span className="text-slate-700 font-extrabold block">Akses Multi-Gudang:</span>
                <span id="perm-user-multiwh-desc" className="text-[10px] text-slate-500 block leading-tight">{multi ? 'Bisa akses & kelola kedua gudang' : `Terkunci di Gudang ${user?.warehouse ?? session.warehouse}`}</span>
              </div>
              <button type="button" id="btn-perm-toggle-multiwh" onClick={toggleMulti} disabled={!values} className={`px-2.5 py-1 rounded-xl text-[10px] font-black transition flex items-center gap-1 ${multi ? 'bg-emerald-600 text-white shadow-xs cursor-pointer' : 'bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer'}`}>
                {multi ? <><Check className="w-3 h-3" aria-hidden="true" /> <span>MBI &amp; MAI Aktif</span></> : <><Lock className="w-3 h-3" aria-hidden="true" /> <span>1 Gudang Saja</span></>}
              </button>
            </div>
          </div>
        </div>

        <div className="pt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-600 mr-1 flex items-center gap-1.5"><Zap className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /> Preset Cepat:</span>
          {PRESETS.map(([key, label, cls]) => (
            <button key={key} type="button" onClick={() => preset(key)} className={`px-3 py-1.5 rounded-xl ${cls} border text-xs font-bold transition flex items-center gap-1 shadow-2xs`}><span>{label}</span></button>
          ))}
        </div>
      </div>

      <div id="perm-categories-container" className="space-y-6">
        {values && (data?.definitions ?? []).map((cat) => {
          const Icon = ICONS[cat.icon] || Shield;
          const granted = cat.items.filter((it) => values[it.key] === true).length;
          const total = cat.items.length;
          return (
            <div key={cat.category} className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold"><Icon className="w-4 h-4" aria-hidden="true" /></div>
                  <div>
                    <h4 className="font-extrabold text-sm text-slate-900">{cat.category}</h4>
                    <p className="text-[11px] text-slate-500">{total} opsi kewenangan</p>
                  </div>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${granted === total ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : (granted === 0 ? 'bg-rose-100 text-rose-800 border border-rose-300' : 'bg-slate-100 text-slate-700 border border-slate-200')}`}>{granted} / {total} Diizinkan</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {cat.items.map((it) => {
                  const on = values[it.key] === true;
                  return (
                    <div key={it.key} id={`perm-box-${it.key}`} className={`p-3.5 rounded-2xl border transition flex flex-col justify-between gap-3 ${on ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/50'}`}>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">{it.label}</span>
                          <span id={`status-tag-${it.key}`} className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${on ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}>{on ? '🟢 Diizinkan' : '🔴 Ditolak'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 leading-snug">{it.desc}</p>
                      </div>
                      <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/60">
                        <button type="button" onClick={() => toggle(it.key, true)} id={`btn-allow-${it.key}`} aria-pressed={on} className={`${BTN_BASE} ${on ? 'bg-emerald-600 text-white font-extrabold shadow-sm' : 'bg-white hover:bg-emerald-50 text-slate-600 border border-slate-200'}`}><Check className="w-3.5 h-3.5" aria-hidden="true" /><span>IZINKAN</span></button>
                        <button type="button" onClick={() => toggle(it.key, false)} id={`btn-deny-${it.key}`} aria-pressed={!on} className={`${BTN_BASE} ${!on ? 'bg-rose-600 text-white font-extrabold shadow-sm' : 'bg-white hover:bg-rose-50 text-slate-600 border border-slate-200'}`}><X className="w-3.5 h-3.5" aria-hidden="true" /><span>TOLAK</span></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="sticky bottom-4 z-20 bg-slate-900/95 backdrop-blur-md rounded-3xl p-4 sm:p-5 text-white shadow-2xl border border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs">
            <div className="w-9 h-9 rounded-2xl bg-teal-500/20 text-teal-400 flex items-center justify-center flex-shrink-0 border border-teal-500/30"><ShieldAlert className="w-5 h-5" aria-hidden="true" /></div>
            <div>
              <span className="font-bold text-white block">Simpan Perubahan Hak Akses</span>
              <span className="text-slate-300 text-[11px]">Perubahan langsung aktif dan otomatis tersinkron ke semua perangkat (HP &amp; Laptop).</span>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <button type="button" onClick={() => select(selectedId)} className="px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition">Batal / Muat Ulang</button>
            <button type="button" onClick={save} disabled={busy} id="btn-save-perm-bottom" className="px-6 py-2.5 rounded-2xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-black text-xs shadow-lg transition flex items-center gap-2 cursor-pointer active:scale-95">
              <Check className="w-4 h-4" aria-hidden="true" /><span>Simpan Sekarang</span>
            </button>
          </div>
      </div>
    </div>
  );
}
