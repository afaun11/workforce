// Toast hasil scan — markup dari legacy/index.html (#attendance-success-toast, baris 4268-4320),
// gaya per jenis dari showProfessionalAttendanceToast(). Tampil 3 detik (owner 2 Des 2026), bisa ditutup dengan tombol silang.
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import BodyPortal from '../BodyPortal.jsx';

const DURATION_MS = 3000;

function look(t) {
  if (t.kind === 'error') {
    return {
      card: 'bg-white/98 backdrop-blur-md rounded-3xl border-2 border-rose-500 shadow-2xl shadow-rose-950/25 overflow-hidden',
      header: 'p-4 bg-gradient-to-r from-rose-600 to-rose-700 text-white flex items-center justify-between',
      Icon: AlertCircle, pill: 'GAGAL', pillCls: 'px-2.5 py-1 rounded-xl text-xs font-black bg-rose-100 text-rose-900 border border-rose-300 shrink-0',
      statusCls: 'font-bold text-rose-700', bar: 'h-full bg-rose-500', status: t.statusText,
    };
  }
  if (t.kind === 'warning') {
    return {
      card: 'bg-white/98 backdrop-blur-md rounded-3xl border-2 border-amber-500 shadow-2xl shadow-amber-950/25 overflow-hidden',
      header: 'p-4 bg-gradient-to-r from-amber-600 to-amber-700 text-white flex items-center justify-between',
      Icon: AlertTriangle, pill: 'PERHATIAN', pillCls: 'px-2.5 py-1 rounded-xl text-xs font-black bg-amber-100 text-amber-900 border border-amber-300 shrink-0',
      statusCls: 'font-bold text-amber-700', bar: 'h-full bg-amber-500', status: t.statusText,
    };
  }
  const isIn = t.type !== 'check_out';
  return {
    card: 'bg-white/98 backdrop-blur-md rounded-3xl border-2 border-emerald-500 shadow-2xl shadow-emerald-950/25 overflow-hidden',
    header: isIn ? 'p-4 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between' : 'p-4 bg-gradient-to-r from-sky-600 to-blue-700 text-white flex items-center justify-between',
    Icon: CheckCircle2, pill: isIn ? 'MASUK' : 'PULANG',
    pillCls: isIn ? 'px-2.5 py-1 rounded-xl text-xs font-black bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0' : 'px-2.5 py-1 rounded-xl text-xs font-black bg-sky-100 text-sky-900 border border-sky-300 shrink-0',
    statusCls: t.isLate ? 'font-bold text-amber-700' : 'font-bold text-emerald-700', bar: isIn ? 'h-full bg-emerald-500' : 'h-full bg-sky-500',
    status: t.isLate ? 'Terlambat' : t.statusText,
  };
}

/** toast = hasil scan dari server ({ kind, type, title, subtitle, name, nik, dept, warehouse, time, statusText, isLate }) + seq unik. */
export default function AttendanceToast({ toast, onClose }) {
  const [visible, setVisible] = useState(false);
  const [running, setRunning] = useState(false);
  const timers = useRef([]);

  useEffect(() => {
    if (!toast) return undefined;
    // Komponen di-remount per scan (key = seq), jadi state awal selalu bersih.
    timers.current = [
      setTimeout(() => setVisible(true), 10),
      setTimeout(() => setRunning(true), 40),
      setTimeout(() => setVisible(false), DURATION_MS),
      setTimeout(() => onClose(), DURATION_MS + 300),
    ];
    return () => timers.current.forEach(clearTimeout);
  }, [toast, onClose]);

  if (!toast) return null;
  const s = look(toast);
  const dept = String(toast.dept || 'STAFF').toUpperCase();
  return (
    <BodyPortal>
    <div id="attendance-success-toast" role="status" aria-live="assertive" className={`fixed top-5 left-1/2 -translate-x-1/2 z-[9999] w-[94vw] max-w-md transition-all duration-300 transform pointer-events-none select-none ${visible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'}`}>
      <div id="toast-card-container" className={s.card}>
        <div id="toast-header-bg" className={s.header}>
          <div className="flex items-center gap-2.5">
            <div id="toast-header-icon-box" className="w-8 h-8 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center shrink-0 shadow-xs">
              <s.Icon className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div>
              <h4 id="toast-title" className="font-black text-sm tracking-tight leading-tight">{toast.title}</h4>
              <p id="toast-subtitle" className="text-[10px] text-emerald-100 font-medium">{toast.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span id="toast-wh-badge" className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-white/20 text-white border border-white/30">{String(toast.warehouse || 'MBI').replace('Gudang ', '')}</span>
            <button type="button" onClick={() => { setVisible(false); setTimeout(onClose, 300); }} className="pointer-events-auto p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition" aria-label="Tutup notifikasi">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-center gap-3.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
            <div id="toast-avatar" className="w-12 h-12 rounded-2xl bg-slate-900 text-white font-black text-base flex items-center justify-center shrink-0 shadow-xs">
              {String(toast.name || 'K').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h3 id="toast-emp-name" className="font-extrabold text-sm text-slate-900 leading-snug truncate">{toast.name || '-'}</h3>
              <p id="toast-emp-nik-dept" className="text-xs text-slate-500 font-mono flex items-center gap-1.5 mt-0.5">
                {toast.nik && toast.nik !== '-' ? <><span className="font-bold text-teal-700">{toast.nik}</span> • <span>{dept}</span></> : <span>{dept}</span>}
              </p>
            </div>
            <span id="toast-type-pill" className={s.pillCls}>{s.pill}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-100/70 border border-slate-200 flex items-center justify-between">
              <span className="text-slate-500 text-[11px] font-medium">Waktu Absen:</span>
              <span id="toast-time" className="font-mono font-bold text-slate-800">{toast.time}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-100/70 border border-slate-200 flex items-center justify-between">
              <span className="text-slate-500 text-[11px] font-medium">Status Jam:</span>
              <span id="toast-status-badge" className={s.statusCls}>{s.status}</span>
            </div>
          </div>
        </div>

        <div className="bg-slate-100 h-1.5 w-full overflow-hidden">
          <div id="toast-progress-bar" className={s.bar} style={{ width: running ? '0%' : '100%', transition: running ? `width ${DURATION_MS / 1000}s linear` : 'none' }} />
        </div>
      </div>
    </div>
    </BodyPortal>
  );
}
