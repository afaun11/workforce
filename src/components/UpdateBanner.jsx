// Pemberitahuan "Pembaruan Sistem Tersedia" — port checkAppVersionUpdate() / showAppUpdateBanner() dari kode live
// 1 Des 2026 (config.js). Membaca /version.json (tanpa cache) 8 detik setelah dibuka, tiap 3 menit saat tab
// terlihat, dan saat tab aktif kembali (jeda minimal 60 detik). Versi build = __APP_VERSION__ (vite.config.js).
// "Nanti Saja" = tunda 15 menit untuk versi itu. Satu fetch kecil — tidak membebani HP.
import { useEffect, useRef, useState } from 'react';
import BodyPortal from './BodyPortal.jsx';

const CURRENT = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
const MIN_GAP_MS = 60 * 1000;
const POLL_MS = 3 * 60 * 1000;
const SNOOZE_MS = 15 * 60 * 1000;

/** parseAppVersionTuple(): "20261201_v2" -> [20261201, 2] */
function parse(v) {
  const m = String(v || '').trim().match(/^(\d{8})(?:[_.-]?v?(\d+))?$/i);
  return m ? [Number(m[1]) || 0, Number(m[2] || '1') || 1] : null;
}
function isNewerVersion(remote, local) {
  const r = parse(remote);
  const l = parse(local);
  if (!r || !l) return false;
  return r[0] !== l[0] ? r[0] > l[0] : r[1] > l[1];
}

export default function UpdateBanner() {
  const [newVer, setNewVer] = useState('');
  const lastCheck = useRef(0);
  const snooze = useRef({ version: '', until: 0 });

  useEffect(() => {
    if (!CURRENT) return undefined;
    let busy = false;
    const check = async (force = false) => {
      const now = Date.now();
      if (busy || navigator.onLine === false || (!force && now - lastCheck.current < MIN_GAP_MS)) return;
      busy = true;
      lastCheck.current = now;
      try {
        const res = await fetch(`/version.json?_vt=${now}`, { cache: 'no-store' });
        if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return;
        const remote = String((await res.json())?.version || '').trim();
        if (!isNewerVersion(remote, CURRENT)) {
          setNewVer('');
        } else if (!(snooze.current.version === remote && Date.now() < snooze.current.until)) {
          setNewVer(remote);
        }
      } catch {
        // offline / server sedang restart — coba lagi di jadwal berikutnya
      } finally {
        busy = false;
      }
    };
    const first = setTimeout(() => check(true), 8000);
    const poll = setInterval(() => document.visibilityState === 'visible' && check(), POLL_MS);
    const wake = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', wake);
    };
  }, []);

  if (!newVer) return null;

  // applyAppUpdateAndReload(): muat ulang dengan ?_v= supaya index.html pasti diambil baru
  const apply = () => {
    const u = new URL(window.location.href);
    u.searchParams.set('_v', newVer);
    window.location.replace(u.toString());
  };
  const later = () => {
    snooze.current = { version: newVer, until: Date.now() + SNOOZE_MS };
    setNewVer('');
  };

  return (
    <BodyPortal>
      <div id="app-update-banner" className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs transition-opacity duration-200">
        <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 text-center relative overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="app-update-title">
          <div className="w-14 h-14 mx-auto mb-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shadow-inner">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
          </div>
          <h3 id="app-update-title" className="text-base font-extrabold text-slate-900 tracking-tight">Pembaruan Sistem Tersedia</h3>
          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
            Versi terbaru sistem sudah siap digunakan. Silakan perbarui halaman untuk menerapkan pembaruan.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button type="button" onClick={apply} className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs transition shadow-md shadow-emerald-600/20 cursor-pointer flex items-center justify-center gap-2">
              <span>Perbarui Sekarang</span>
            </button>
            <button type="button" onClick={later} className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs transition cursor-pointer">
              Nanti Saja
            </button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
