// Konfirmasi absen pulang cepat — markup dari kode live 1 Des 2026 (scanner.js showEarlyCheckoutConfirmModal()).
// Server mengirim { kind: 'confirm', name, nik, dept, warehouse, inTimeStr, durationText, minHours }.
// Enter dikunci (supaya Barcode Gun tidak bisa mengonfirmasi tanpa sengaja), Esc / klik latar = Batal.
import { useCallback, useEffect, useRef } from 'react';
import BodyPortal from '../BodyPortal.jsx';

export default function EarlyCheckoutModal({ info, onResult }) {
  const done = useRef(false);
  const finish = useCallback((accepted) => {
    if (done.current) return;
    done.current = true;
    onResult(accepted);
  }, [onResult]);

  useEffect(() => {
    document.activeElement?.blur?.();
    const keyGuard = (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    };
    document.addEventListener('keydown', keyGuard, true);
    return () => document.removeEventListener('keydown', keyGuard, true);
  }, [finish]);

  const hours = info.minHours ?? 4;
  return (
    <BodyPortal>
      <div
        id="early-checkout-confirm-modal"
        className="fixed inset-0 z-[10050] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={(ev) => ev.target === ev.currentTarget && finish(false)}
      >
        <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border-2 border-amber-400 overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="early-co-title">
          <div className="p-4 sm:p-5 bg-gradient-to-r from-amber-500 to-orange-600 text-white flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <div>
              <h3 id="early-co-title" className="font-black text-base tracking-tight leading-tight">Konfirmasi Absen Pulang Cepat</h3>
              <p className="text-xs text-amber-100 font-semibold mt-0.5">Durasi kerja masih kurang dari {hours} jam</p>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="flex items-center gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="w-11 h-11 rounded-xl bg-slate-900 text-white font-black text-base flex items-center justify-center shrink-0">
                {(info.name || 'K').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-extrabold text-sm text-slate-900 truncate">{info.name || '-'}</div>
                <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                  <span className="font-bold text-teal-700">{info.nik || '-'}</span> • {(info.dept || 'STAFF').toUpperCase()} • {info.warehouse || 'MBI'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-center">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Jam Masuk</div>
                <div className="text-sm font-black font-mono text-slate-900 mt-1">{info.inTimeStr || '-'}</div>
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 text-center">
                <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600">Baru Berjalan</div>
                <div className="text-sm font-black text-rose-700 mt-1">{info.durationText || '-'}</div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
              Karyawan ini baru absen masuk <b>{info.durationText || '-'}</b> yang lalu (kurang dari batas jeda <b>{hours} jam</b>).
              {' '}Jika tidak sengaja melakukan scan 2 kali atau salah pilih tombol, silakan tekan <b>Batal</b>.
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button type="button" id="btn-early-co-cancel" onClick={() => finish(false)} className="py-3 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-md transition cursor-pointer">
                Batal (Tetap Shift)
              </button>
              <button type="button" id="btn-early-co-confirm" onClick={() => finish(true)} className="py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-md transition cursor-pointer">
                Ya, Absen Pulang
              </button>
            </div>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
