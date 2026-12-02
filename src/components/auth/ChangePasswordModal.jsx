// Modal wajib ganti password — markup dari legacy/index.html (#first-login-modal, baris 1187-1212).
// Aplikasi lama: minimal 6 karakter. Sekarang minimal 8 & tidak boleh password bawaan (aturan server).
// "Password Saat Ini" hanya muncul bila password login tidak tersimpan di memori (mis. halaman dimuat ulang).
import { useState } from 'react';
import { useSession } from '../../context/SessionContext.jsx';

const INPUT = 'w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none';
const LABEL = 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1';

export default function ChangePasswordModal() {
  const { changePassword, hasPendingPassword, logout } = useSession();
  const [needCurrent] = useState(() => !hasPendingPassword());
  const [current, setCurrent] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const a = p1.trim();
    if (a.length < 8) return setError('Password baru minimal 8 karakter!');
    if (a !== p2.trim()) return setError('Konfirmasi password baru tidak cocok!');
    setBusy(true);
    try {
      await changePassword({ currentPassword: needCurrent ? current : undefined, newPassword: a });
      window.alert('Password pribadi berhasil disimpan! Selamat datang di WFM Medika.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
    return undefined;
  };

  return (
    <div id="first-login-modal" className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="first-login-title">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
        <div className="text-center pb-2 border-b border-slate-100">
          <h3 id="first-login-title" className="font-black text-base text-slate-900">Ubah Password Pribadi</h3>
          <p className="text-xs text-slate-500 mt-0.5">Silakan buat password pribadi baru Anda untuk mengamankan akun.</p>
        </div>

        {error && <div id="pwd-change-alert" role="alert" className="p-3 rounded-xl text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200">{error}</div>}

        <form onSubmit={submit} className="space-y-3.5" noValidate>
          {needCurrent && (
            <div>
              <label htmlFor="cur-pwd" className={LABEL}>Password Saat Ini *</label>
              <input type="password" id="cur-pwd" required autoComplete="current-password" placeholder="Password yang dipakai untuk login" value={current} onChange={(e) => setCurrent(e.target.value)} className={INPUT} />
            </div>
          )}
          <div>
            <label htmlFor="new-pwd-1" className={LABEL}>Password Baru *</label>
            <input type="password" id="new-pwd-1" required autoComplete="new-password" placeholder="Minimal 8 karakter" value={p1} onChange={(e) => setP1(e.target.value)} className={INPUT} />
          </div>
          <div>
            <label htmlFor="new-pwd-2" className={LABEL}>Ulangi Password Baru *</label>
            <input type="password" id="new-pwd-2" required autoComplete="new-password" placeholder="Ulangi password baru" value={p2} onChange={(e) => setP2(e.target.value)} className={INPUT} />
          </div>
          <button type="submit" disabled={busy} className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl transition shadow-xs">
            {busy ? 'Menyimpan...' : 'Simpan Password Baru & Masuk'}
          </button>
          <button type="button" onClick={logout} className="w-full py-2 text-[11px] font-bold text-slate-500 hover:text-slate-800 transition">
            Batal &amp; Logout
          </button>
        </form>
      </div>
    </div>
  );
}
