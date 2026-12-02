// Layar Pengaturan Akun & Profil — markup dari legacy/index.html (#view-settings, baris 3048-3328); logika dari
// renderAccountSettingsForm(), handleSaveAccountSettings(), setAppThemeByAdmin(), applyWebFont().
// Ganti kata sandi di sini wajib memasukkan kata sandi saat ini (legacy tidak meminta) dan minimal 8 karakter.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useSession } from '../context/SessionContext.jsx';
import { applyAppTheme, applyWebFont } from '../lib/ui.js';
import BackupCard from '../components/settings/BackupCard.jsx';

const LABEL = 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1';
const FIELD = 'w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none';
const ALERT_ERR = 'p-4 rounded-2xl text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200';
const ALERT_OK = 'p-4 rounded-2xl text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300';
const readPref = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };

const THEMES = [
  { key: 'navy', dot: '#1e3a5f', name: 'Biru Navy (Default)', tag: 'bg-blue-900', desc: 'Nuansa biru navy eksekutif & berkelas. Tidak terlalu cerah dan tidak terlalu gelap, sangat nyaman untuk operasional harian.', palette: [['#132237', 'Sidebar Navy'], ['#1e3a5f', 'Primary Navy'], ['#264a78', 'Hover'], ['#e8f0fe', 'Light Tint']] },
  { key: 'emerald', dot: '#065f46', name: 'Emerald Medika', tag: 'bg-emerald-800', desc: 'Nuansa hijau zamrud medika / farmasi kesehatan. Teduh, sejuk di mata, dan memberikan karakter medis modern.', palette: [['#06392b', 'Sidebar Emerald'], ['#065f46', 'Primary Emerald'], ['#047857', 'Hover'], ['#ecfdf5', 'Light Tint']] },
  { key: 'indigo', dot: '#312e81', name: 'Royal Indigo', tag: 'bg-indigo-900', desc: 'Nuansa deep indigo violet modern. Kontras tinggi, futuristik, dan memberikan kesan enterprise yang elegan.', palette: [['#19173d', 'Sidebar Indigo'], ['#312e81', 'Primary Indigo'], ['#3730a3', 'Hover'], ['#eef2ff', 'Light Tint']] },
];
const FONTS = [
  { key: 'plus-jakarta', family: "'Plus Jakarta Sans', sans-serif", name: 'Plus Jakarta Sans', badge: 'Saran Terbaik', badgeCls: 'px-2 py-0.5 rounded-full text-[9px] font-black bg-slate-900 text-white', desc: 'Font modern Indonesia standar startup & enterprise. Sangat jernih, tegas, dan proporsional di layar HP & laptop.' },
  { key: 'inter', family: "'Inter', sans-serif", name: 'Inter', badge: 'Standar SaaS', badgeCls: 'px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-700 border', desc: 'Standar internasional aplikasi cloud dunia. Presisi tinggi dengan angka tabular yang sangat rapi untuk data tabel.' },
  { key: 'times', family: "'Times New Roman', Times, serif", name: 'Times New Roman', badge: 'Klasik / Formal', badgeCls: 'px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-700 border', desc: 'Font serif klasik formal seperti dokumen surat dinas cetak & berkas Microsoft Word.' },
];

export default function SettingsView({ session, onOpenAudio }) {
  const { changePassword, refreshSession } = useSession();
  const u = session.user;
  const role = u.role;
  const isAdmin = role === 'admin' || role === 'superadmin';
  const canTheme = (isAdmin || role === 'manager') && !session.isScanner;
  const canAudio = (isAdmin || session.permissions?.perm_sys_audio_settings === true) && !session.isScanner;
  const [f, setF] = useState(() => ({ name: u.name || '', phone: u.phone || '', email: u.email || '', p0: '', p1: '', p2: '' }));
  const [alertBox, setAlertBox] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState(() => readPref('wfm_app_theme', 'navy'));
  const [font, setFont] = useState(() => readPref('wfm_app_font', 'plus-jakarta'));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const fail = (text) => setAlertBox({ ok: false, text });

  const save = async (e) => {
    e.preventDefault();
    const name = f.name.trim(); const p1 = f.p1.trim(); const p2 = f.p2.trim();
    if (!name) { fail('Nama lengkap karyawan tidak boleh kosong!'); return; }
    if (p1 || p2) {
      if (p1.length < 8) { fail('Kata sandi baru minimal 8 karakter!'); return; }
      if (p1 !== p2) { fail('Konfirmasi kata sandi baru tidak cocok!'); return; }
      if (!f.p0) { fail('Masukkan kata sandi saat ini untuk mengganti kata sandi.'); return; }
    }
    setBusy(true);
    try {
      await api('/api/account/profile', { method: 'PUT', body: { name, phone: f.phone.trim(), email: f.email.trim() } });
      if (p1) await changePassword({ currentPassword: f.p0, newPassword: p1 });
      await refreshSession();
      setF((x) => ({ ...x, p0: '', p1: '', p2: '' }));
      setAlertBox({ ok: true, text: 'Perubahan akun & data karyawan berhasil disimpan! Data kata sandi terbaru otomatis diperbarui di sistem.' });
      window.alert('Pengaturan akun berhasil disimpan!\nData profil dan kata sandi terbaru Anda telah tersimpan.');
    } catch (err) {
      fail(err.message);
    } finally {
      setBusy(false);
    }
  };

  const chooseTheme = async (key) => {
    if (!canTheme) { window.alert('Akses Ditolak: Hanya Akun Administrator atau Manager yang berwenang mengubah tema warna sistem.'); return; }
    try {
      await api('/api/ui-settings', { method: 'PUT', body: { theme: key } });
      setTheme(applyAppTheme(key, true));
    } catch (err) { window.alert(err.message); }
  };
  const chooseFont = (key) => setFont(applyWebFont(key, true));

  return (
    <div id="view-settings" className="view-panel space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight">Pengaturan Akun &amp; Profil</h2>
          <p className="text-xs text-slate-500 mt-0.5">Kelola identitas, nomor telepon, email, dan kata sandi akun Anda.</p>
        </div>
        <div id="settings-status-badge" className="px-3 py-1.5 bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-slate-900" />
          Akun Terverifikasi
        </div>
      </div>

      <div id="settings-alert" role="status" className={alertBox ? (alertBox.ok ? ALERT_OK : ALERT_ERR) : 'hidden p-4 rounded-2xl text-xs font-bold shadow-xs'}>{alertBox?.text}</div>

      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div id="settings-avatar" className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center font-black text-lg shadow-xs">{(u.name || 'U').charAt(0).toUpperCase()}</div>
            <div>
              <h3 id="settings-header-name" className="font-extrabold text-sm text-slate-900">{u.name || 'User'}</h3>
              <p id="settings-header-nik" className="text-xs text-slate-500 font-mono">NIK: {u.nik || '-'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span id="settings-wh-badge" className="px-2.5 py-1 bg-slate-100 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold">Gudang {u.warehouse || session.warehouse}</span>
            <span id="settings-role-badge" className="px-2.5 py-1 bg-slate-900 text-white rounded-lg text-xs font-bold">{(u.role || 'staff').toUpperCase()}</span>
            <span id="settings-dept-badge" className="px-2.5 py-1 bg-slate-100 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold">{(u.dept || 'Staff').toUpperCase()}</span>
          </div>
        </div>

        <form onSubmit={save} className="p-6 space-y-6">
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Informasi Pribadi &amp; Kontak</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="setting-nik" className={LABEL}>ID Karyawan / NIK (ID Login)</label>
                <input type="text" id="setting-nik" readOnly value={u.nik || ''} className="w-full px-3.5 py-2.5 bg-slate-100 border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-600 cursor-not-allowed" />
              </div>
              <div>
                <label htmlFor="setting-name" className={LABEL}>Nama Lengkap Karyawan *</label>
                <input type="text" id="setting-name" required maxLength={120} value={f.name} onChange={set('name')} placeholder="Masukkan nama lengkap..." className={`${FIELD} font-bold text-slate-900`} />
              </div>
              <div>
                <label htmlFor="setting-phone" className={LABEL}>No. Telepon / WhatsApp</label>
                <input type="text" id="setting-phone" maxLength={30} value={f.phone} onChange={set('phone')} placeholder="Contoh: 081234567890" className={`${FIELD} font-medium text-slate-900`} />
              </div>
              <div>
                <label htmlFor="setting-email" className={LABEL}>Alamat Email</label>
                <input type="email" id="setting-email" maxLength={120} value={f.email} onChange={set('email')} placeholder="Contoh: karyawan@medika.com" className={`${FIELD} font-medium text-slate-900`} />
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-4 border-t border-slate-100">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Keamanan &amp; Kata Sandi</h4>
              <p className="text-[11px] text-slate-500 mt-0.5">Kosongkan jika Anda tidak ingin mengganti kata sandi akun saat ini.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="setting-pwd-1" className={LABEL}>Kata Sandi Baru (Opsional)</label>
                <input type="password" id="setting-pwd-1" autoComplete="new-password" maxLength={72} value={f.p1} onChange={set('p1')} placeholder="Minimal 8 karakter..." className={FIELD} />
              </div>
              <div>
                <label htmlFor="setting-pwd-2" className={LABEL}>Konfirmasi Kata Sandi Baru</label>
                <input type="password" id="setting-pwd-2" autoComplete="new-password" maxLength={72} value={f.p2} onChange={set('p2')} placeholder="Ulangi kata sandi baru..." className={FIELD} />
              </div>
              {(f.p1 || f.p2) && (
                <div>
                  <label htmlFor="setting-pwd-0" className={LABEL}>Kata Sandi Saat Ini *</label>
                  <input type="password" id="setting-pwd-0" autoComplete="current-password" maxLength={72} value={f.p0} onChange={set('p0')} placeholder="Masukkan kata sandi saat ini..." className={FIELD} />
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button type="submit" disabled={busy} className="w-full sm:w-auto px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center justify-center">Simpan Perubahan Akun</button>
          </div>
        </form>
      </div>

      <div id="admin-theme-settings-card" className={`${canTheme ? '' : 'hidden '}bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-sm text-slate-900">Tema Warna Tampilan Aplikasi (Sinkronisasi Global)</h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-900 border border-blue-300 uppercase tracking-wider">Khusus Admin</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Pilih warna tema utama sistem. Saat Admin mengubah tema di sini, seluruh akun (Supervisor, Coordinator, Scanner, &amp; Staff) di semua HP &amp; laptop otomatis ikut berganti secara serentak.</p>
          </div>
          <span className="px-2.5 py-1 bg-slate-100 text-slate-700 text-[10px] font-bold rounded-lg border border-slate-200 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Auto-Sync Realtime</span>
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {THEMES.map((t) => {
            const on = theme === t.key;
            return (
              <div key={t.key} role="button" tabIndex={0} onClick={() => chooseTheme(t.key)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chooseTheme(t.key); } }} data-theme-key={t.key} aria-pressed={on} className={`theme-choice-card cursor-pointer p-4 rounded-2xl border-2 transition hover:shadow-md flex flex-col justify-between ${on ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-500/20' : 'border-slate-300 bg-white'}`}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-4 h-4 rounded-full border border-white shadow-xs shrink-0" style={{ backgroundColor: t.dot }} />
                      <span className="text-xs font-black text-slate-900">{t.name}</span>
                    </div>
                    <span className={`theme-active-tag${on ? '' : ' hidden'} px-2 py-0.5 rounded-full text-[9px] font-black ${t.tag} text-white`}>Aktif ✓</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">{t.desc}</p>
                </div>
                <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">Palet Warna</span>
                  <div className="flex items-center gap-1">
                    {t.palette.map(([c, title], i) => <span key={c} className={`w-3.5 h-3.5 rounded shadow-2xs${i === 3 ? ' border border-slate-200' : ''}`} style={{ backgroundColor: c }} title={title} />)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="font-extrabold text-sm text-slate-900">Tipografi &amp; Font Tampilan Web (Secara Keseluruhan)</h3>
            <p className="text-xs text-slate-500 mt-0.5">Pilih jenis font yang paling nyaman untuk seluruh teks, tabel data, tombol, dan kartu operasional.</p>
          </div>
          <span className="px-2.5 py-1 bg-slate-100 text-slate-700 text-[10px] font-bold rounded-lg border border-slate-200">Tersimpan Otomatis</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {FONTS.map((ft) => {
            const on = font === ft.key;
            const first = ft.key === 'plus-jakarta';
            return (
              <div key={ft.key} role="button" tabIndex={0} onClick={() => chooseFont(ft.key)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chooseFont(ft.key); } }} data-font-key={ft.key} aria-pressed={on} className={`font-choice-card cursor-pointer p-4 rounded-2xl ${first ? 'border-2' : 'border'} transition hover:shadow-md${first ? '' : ' hover:border-slate-300'} flex flex-col justify-between ${on ? 'border-teal-600 bg-teal-50/50 ring-2 ring-teal-500/20' : 'border-slate-200 bg-white'}`}>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-900" style={{ fontFamily: ft.family }}>{ft.name}</span>
                    <span className={ft.badgeCls}>{ft.badge}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug" style={{ fontFamily: ft.family }}>{ft.desc}</p>
                </div>
                <div className={`mt-3 pt-2 border-t ${first ? 'border-slate-200 text-slate-800' : 'border-slate-100 text-slate-700'} text-[11px] font-bold${ft.key === 'times' ? '' : ' font-mono'}`} style={ft.key === 'times' ? { fontFamily: ft.family } : undefined}>Aa Bb Gg 123 • Rp 45.000</div>
              </div>
            );
          })}
        </div>
      </div>

      {canTheme && <BackupCard session={session} isAdmin={isAdmin} />}

      <div id="admin-audio-settings-card" className={`${canAudio ? '' : 'hidden '}bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-3xl p-6 shadow-xl space-y-4 border border-slate-700`}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-base text-white tracking-tight">Suara Notifikasi Presensi Barcode</h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-white text-slate-950 uppercase tracking-wider">Khusus Admin</span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
              Sistem menggunakan berkas audio resmi: <b className="text-white font-bold">suara absen-berhasil.mpeg</b> (Masuk &amp; Pulang) dan <b className="text-white font-bold">suara absen-gagal.mpeg</b> (Gagal &amp; Di Luar Lokasi).
            </p>
          </div>
          <button type="button" onClick={onOpenAudio} className="px-5 py-3 bg-white hover:bg-slate-100 text-slate-950 rounded-2xl text-xs font-black transition flex items-center shadow-md active:scale-95"><span>Buka Panel Pengaturan Suara</span></button>
        </div>
      </div>
    </div>
  );
}
