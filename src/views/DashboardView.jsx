// Dashboard — markup dari legacy/index.html (#view-dashboard, baris 1425-1606); angka = refreshAllDashboardData(),
// jam = updateRealtimeDashboardDate(), kartu antrean = navigateToPendingApproval().
import { useEffect, useState } from 'react';
import { BarChart3, CalendarDays, CalendarHeart, Clock, FileText, MousePointerClick, Stethoscope, UserCheck, Users } from 'lucide-react';
import { api } from '../lib/api.js';

const TZ = 'Asia/Jakarta';
const dateText = (d) => d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
const timeText = (d) => `${d.toLocaleTimeString('en-GB', { timeZone: TZ, hour12: false })} WIB`;
const BADGE_ON = 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300';
const BADGE_OFF = 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-200 text-slate-700 border border-slate-300';
// Kartu antrean: legacy menambah border-amber-300 + bg-amber-50/40 lewat JS dan di Tailwind CDN kelas itu yang menang;
// build biasa tidak, jadi warna slate diganti (bukan ditumpuk) saat ada pending.
const CARD = 'group p-4 rounded-2xl border hover:bg-white hover:border-slate-400 hover:shadow-md transition cursor-pointer select-none relative flex flex-col justify-between';
const CARD_IDLE = ' border-slate-200 bg-slate-50/60';
const CARD_HOT = ' border-amber-300 bg-amber-50/40';
const QUICK = 'bg-white p-5 rounded-2xl border border-slate-200 text-left hover:border-slate-400 hover:shadow-xs transition';

/** Hitungan & catatan kartu antrean sesuai hak approve (Manager / SPV / lainnya). */
function queue(p, canMgr, canSpv) {
  const mgr = p?.pending_manager ?? 0;
  const spv = p?.pending ?? 0;
  if (canMgr) {
    const note = mgr > 0 ? `${mgr} Siap Final Manager${spv > 0 ? ` (${spv} di SPV)` : ''}` : (spv > 0 ? `${spv} Menunggu SPV (Bisa Langsung)` : 'Semua Selesai Disetujui');
    return { count: mgr + spv, note };
  }
  if (canSpv) return { count: spv, note: spv > 0 ? 'Menunggu Persetujuan SPV' : 'Semua Selesai Direview' };
  const n = mgr + spv;
  return { count: n, note: n > 0 ? 'Dalam Proses Approval' : 'Semua Selesai Disetujui' };
}

export default function DashboardView({ session, onNavigate, onOpenPending }) {
  const warehouse = session.warehouse;
  const perm = (k) => session.permissions?.[k] === true;
  const [now, setNow] = useState(() => new Date());
  const [d, setD] = useState(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/dashboard', { signal: ctrl.signal }).then(setD).catch(() => {});
    return () => ctrl.abort();
  }, [warehouse]);

  const role = session.user.role;
  const canApprove = perm('perm_approve_leave_spv') || perm('perm_approve_leave_mgr') || perm('perm_approve_ot_spv') || perm('perm_approve_ot_mgr')
    || ['admin', 'superadmin', 'manager', 'supervisor', 'spv'].includes(role);
  const openPending = (type) => {
    if (!canApprove) { window.alert('Akses Ditolak: Anda tidak memiliki hak akses persetujuan (approval). Hubungi Administrator.'); return; }
    onOpenPending(type);
  };
  const onKey = (type) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPending(type); } };

  const cuti = queue(d?.pending.cuti, perm('perm_approve_leave_mgr'), perm('perm_approve_leave_spv'));
  const sakit = queue(d?.pending.sakit, perm('perm_approve_leave_mgr'), perm('perm_approve_leave_spv'));
  const ot = queue(d?.pending.overtime, perm('perm_approve_ot_mgr'), perm('perm_approve_ot_spv'));
  const cards = [
    { key: 'cuti', id: 'cuti', Icon: CalendarDays, title: 'Pengajuan Cuti', q: cuti, idle: 'Perlu Persetujuan', open: 'Buka Cuti' },
    { key: 'sakit', id: 'sakit', Icon: Stethoscope, title: 'Pengajuan Sakit', q: sakit, idle: 'Perlu Persetujuan', open: 'Buka Sakit' },
    { key: 'overtime', id: 'ot', Icon: Clock, title: 'Pengajuan Lembur', q: ot, idle: 'Perlu Review Upah', open: 'Buka Lembur' },
  ];

  return (
    <div id="view-dashboard" className="view-panel space-y-6">
      <div className="bg-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6 border border-slate-800">
        <div>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="px-3.5 py-1 rounded-full bg-slate-800 text-slate-300 text-xs font-bold border border-slate-700 inline-flex items-center shadow-2xs">
              <span id="dash-date-text">{dateText(now)}</span>
            </span>
            <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-300 text-xs font-mono font-bold border border-slate-700 inline-flex items-center shadow-2xs">
              <span id="dash-time-text">{timeText(now)}</span>
            </span>
          </div>
          <h2 className="text-2xl font-black mt-2 tracking-tight">Portal Manajemen Gudang <span id="dash-wh-label" className="text-white font-black">{warehouse}</span></h2>
          <p className="text-xs text-slate-400 mt-1">Data Karyawan, Presensi Barcode &amp; GPS, Record Absen Harian &amp; Rekap Matriks</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <a href="/docs/BUKU_PANDUAN_WFM_MEDIKA.doc" download="BUKU_PANDUAN_WFM_MEDIKA.doc" className="px-3.5 py-2.5 rounded-2xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 backdrop-blur flex items-center gap-2 text-xs shadow-2xs font-bold text-white transition hover:scale-102 cursor-pointer" title="Unduh Buku Panduan Resmi Sistem format Microsoft Word (.doc)">
            <FileText className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <span>Buku Panduan (Word)</span>
          </a>
          <div className="px-4 py-2.5 rounded-2xl bg-slate-800/80 border border-slate-700 backdrop-blur flex items-center gap-2 text-xs shadow-2xs">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-bold text-slate-200">Sistem Operasional Aktif</span>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Karyawan</p>
              <h3 id="stat-total-emp" className="text-2xl font-black text-slate-900 mt-1">{d?.totalEmployees ?? 0} Orang</h3>
              <p id="stat-wh-note" className="text-[11px] text-slate-500 mt-0.5">Gudang {warehouse}</p>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700"><Users className="w-5 h-5" aria-hidden="true" /></div>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Hadir Hari Ini</p>
              <h3 id="stat-today-att" className="text-2xl font-black text-slate-900 mt-1">{d?.todayAttendance ?? 0} Hadir</h3>
              <p id="stat-today-att-sub" className="text-[11px] text-slate-500 mt-0.5">{d ? `Gudang ${warehouse} • Presensi Masuk Terverifikasi` : 'Presensi Masuk Terverifikasi'}</p>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700"><UserCheck className="w-5 h-5" aria-hidden="true" /></div>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sakit / Cuti Aktif</p>
              <h3 id="stat-today-leave" className="text-2xl font-black text-slate-900 mt-1">{d?.todayLeaves ?? 0} Orang</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Status Disetujui Hari Ini</p>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700"><CalendarHeart className="w-5 h-5" aria-hidden="true" /></div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">Antrean Persetujuan Pengajuan (Supervisor &amp; Manager)</h4>
            </div>
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <MousePointerClick className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
              Klik kartu di bawah untuk langsung menuju halaman persetujuan
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {cards.map(({ key, id, Icon, title, q, idle, open }) => {
              const hot = !!d && q.count > 0;
              return (
                <div key={key} id={`card-pending-${id}`} onClick={() => openPending(key)} onKeyDown={onKey(key)} role="button" tabIndex={0} className={`${CARD}${hot ? CARD_HOT : CARD_IDLE}`}>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                        {title}
                      </span>
                      <span id={`badge-pending-${id}`} className={hot ? BADGE_ON : BADGE_OFF}>{d ? q.count : 0} Pending</span>
                    </div>
                    <h3 id={`stat-pending-${id}`} className="text-2xl font-black text-slate-900">{d ? q.count : 0} Pending</h3>
                  </div>
                  <div className="pt-3 border-t border-slate-200/80 mt-2 flex items-center justify-between text-[11px]">
                    <span id={`note-pending-${id}`} className="text-slate-500 font-medium">{d ? q.note : idle}</span>
                    <span className="font-extrabold text-slate-900 group-hover:translate-x-1 transition-transform inline-flex items-center gap-1">{open} &rarr;</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['leaves', FileText, 'Persetujuan Cuti & Sakit', 'Review & persetujuan izin, sakit, cuti karyawan dua tingkat (SPV & Manager).'],
          ['overtime', Clock, 'Input & Rekap Lembur', 'Pilih massal karyawan (grid), hitung upah otomatis & persetujuan lembur.'],
          ['employees', Users, 'Kelola Data Karyawan', 'Tambah data, cetak ID Card barcode presensi, dan upload Excel.'],
          ['reports-group', BarChart3, 'Laporan & Rekap Absensi', 'Lihat Record Absen Harian dan Rekap Matriks Hari Kerja.'],
        ].map(([view, Icon, title, desc]) => (
          <button key={view} type="button" onClick={() => onNavigate(view)} className={QUICK}>
            <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-800 mb-2"><Icon className="w-4 h-4" aria-hidden="true" /></div>
            <h4 className="font-extrabold text-sm text-slate-900">{title}</h4>
            <p className="text-xs text-slate-500 mt-1">{desc}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
