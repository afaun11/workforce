// Layar login — markup & kelas disalin dari legacy/index.html (#auth-container, baris 584-671).
// Logika: handleLogin() / quickLoginScannerAccount() / updateLoginWhStyle(), sekarang lewat API server.
import { useState } from 'react';
import { useSession } from '../../context/SessionContext.jsx';
import { MbiIcon, MaiIcon } from '../brand/WarehouseLogo.jsx';
import { companyName } from '../../lib/brand.js';
import AuthAlert from './AuthAlert.jsx';

// updateLoginWhStyle() versi engine utama (tanpa "transition"), yang berlaku setelah halaman dimuat
const WH_ACTIVE = 'cursor-pointer p-2.5 rounded-xl border-2 border-slate-900 bg-slate-900 text-white flex items-center justify-center gap-1.5 font-bold text-xs shadow-xs';
const WH_IDLE = 'cursor-pointer p-2.5 rounded-xl border border-slate-300 bg-slate-50 text-slate-700 flex items-center justify-center gap-1.5 font-bold text-xs';

function ScanIcon() {
  return (
    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" />
    </svg>
  );
}

export default function LoginScreen() {
  const { login, scannerLogin, notice } = useSession();
  const [warehouse, setWarehouse] = useState('MBI');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [alert, setAlert] = useState(null);
  const [busy, setBusy] = useState(false);
  const shown = alert ?? notice;

  const showError = (err) => {
    const tone = err?.status === 403 || err?.status === 429 ? 'amber' : 'rose';
    setAlert({ tone, text: err?.message || 'Terjadi kendala saat login. Silakan coba lagi.' });
  };

  const submit = async (e) => {
    e?.preventDefault?.();
    if (busy) return;
    setAlert(null);
    if (!identifier.trim()) {
      setAlert({ tone: 'rose', text: 'Silakan masukkan NIK atau Username Anda.' });
      return;
    }
    setBusy(true);
    try {
      await login({ warehouse, identifier: identifier.trim(), password });
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  const quickScanner = async (wh) => {
    if (busy) return;
    setAlert(null);
    setBusy(true);
    try {
      await scannerLogin(wh);
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  const onEnter = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit(e);
    }
  };

  return (
    <div id="auth-container" className="min-h-screen bg-slate-900 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden relative z-10">
        {/* Top Banner Header */}
        <div className="p-6 bg-gradient-to-br from-slate-900 to-slate-800 text-white text-center">
          <div className="w-16 h-16 rounded-2xl bg-white p-1.5 flex items-center justify-center mx-auto shadow-md mb-3 overflow-hidden relative">
            <div id="login-logo-container" className="w-full h-full flex items-center justify-center">
              {warehouse === 'MAI' ? <MaiIcon size={46} /> : <MbiIcon size={46} />}
            </div>
          </div>
          <h1 id="login-brand-title" className="text-xl font-extrabold tracking-tight">{companyName(warehouse)}</h1>
          <p className="text-xs text-slate-400 mt-0.5">Sistem Presensi &amp; Operasional Gudang</p>
        </div>

        <AuthAlert alert={shown} />

        <div id="form-login-box" className="p-6 space-y-4">
          {/* AKSES CEPAT PORTAL PRESENSI */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-xs text-slate-900">Akses Cepat 1-Klik</h3>
              <span className="text-[10px] font-bold text-slate-500">Instant Access</span>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">POS SCANNER ABSENSI:</div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => quickScanner('MBI')} disabled={busy} className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer">
                  <ScanIcon />
                  <span>Scanner MBI</span>
                </button>
                <button type="button" onClick={() => quickScanner('MAI')} disabled={busy} className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer">
                  <ScanIcon />
                  <span>Scanner MAI</span>
                </button>
              </div>
            </div>
          </div>

          <div className="relative flex py-0.5 items-center">
            <div className="flex-grow border-t border-slate-200" />
            <span className="flex-shrink mx-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Atau Login NIK Mandiri</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <div>
              <span className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">PILIH GUDANG</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Pilih Gudang">
                {['MBI', 'MAI'].map((wh) => (
                  <label key={wh} id={`lbl-login-${wh.toLowerCase()}`} className={warehouse === wh ? WH_ACTIVE : WH_IDLE}>
                    <input type="radio" name="login-warehouse" value={wh} checked={warehouse === wh} onChange={() => setWarehouse(wh)} className="sr-only" />
                    <span>Gudang {wh}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="login-identifier" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">NIK / USERNAME</label>
              <input
                type="text"
                id="login-identifier"
                required
                autoComplete="username"
                placeholder="Masukkan NIK atau Username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                onKeyDown={onEnter}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none font-medium"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">PASSWORD</label>
              <input
                type="password"
                id="login-password"
                required
                autoComplete="current-password"
                placeholder="Masukkan password akun Anda"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={onEnter}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none"
              />
            </div>

            <button type="submit" disabled={busy} className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl transition shadow-lg shadow-slate-900/20 cursor-pointer flex items-center justify-center gap-2">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><polyline points="10 17 15 12 10 7" /><line x1="15" y1="12" x2="3" y2="12" />
              </svg>
              <span>{busy ? 'Memproses...' : 'Masuk Portal'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
