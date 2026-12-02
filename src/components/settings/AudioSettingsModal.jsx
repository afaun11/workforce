// Modal "Pengaturan Suara Notifikasi" — markup dari legacy/index.html (#audio-settings-modal, baris 4128-4265); logika
// dari handleCustomAudioUpload(), playTestAudio(), resetAudioToDefault(), toggleVoiceTTS(), renderAudioSettingsUI().
// Suara kustom disimpan di server (semua HP otomatis memakai), jadi panel "Kirim/Tarik Suara ke Cloud" tidak diperlukan.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { loadCustomSounds, playAttendanceSound, setCustomSound } from '../../lib/sound.js';
import BodyPortal from '../BodyPortal.jsx';

const MAX_BYTES = 2 * 1024 * 1024;
const STATUS = 'text-[10px] font-extrabold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-300';
const readVoice = () => { try { return localStorage.getItem('wfm_sound_voice_enabled') === 'true'; } catch { return false; } };
const readAsDataUrl = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });

const CARDS = [
  { kind: 'success', short: 'in', title: 'Suara Absen Berhasil (Masuk & Pulang)', desc: 'Diputar saat scan absen masuk atau pulang berhasil tercatat', test: 'Putar Suara Berhasil', file: 'suara absen-berhasil.mpeg' },
  { kind: 'error', short: 'err', title: 'Suara Absen Gagal & Di Luar Radius Lokasi', desc: 'Diputar saat staf di luar radius GPS, kartu belum terdaftar, atau dobel absen', test: 'Putar Suara Gagal', file: 'suara absen-gagal.mpeg' },
];

export default function AudioSettingsModal({ onClose }) {
  const [sounds, setSounds] = useState(null);
  const [voice, setVoice] = useState(readVoice);
  const [busy, setBusy] = useState(false);

  useEffect(() => { loadCustomSounds().then(setSounds); }, []);

  const upload = async (card, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|aac|mpeg)$/i.test(file.name)) { window.alert('Format file tidak didukung. Silakan pilih file audio berformat .mp3, .mpeg, .wav, .ogg, atau .m4a.'); return; }
    if (file.size > MAX_BYTES) { window.alert('Ukuran file terlalu besar (maksimal 2 MB). Silakan gunakan file audio ringkas / nada notifikasi.'); return; }
    setBusy(true);
    try {
      let dataUrl = await readAsDataUrl(file);
      if (dataUrl.startsWith('data:;') || dataUrl.startsWith('data:application/octet-stream;')) dataUrl = dataUrl.replace(/^data:[^;]*;/, 'data:audio/mpeg;'); // .mpeg tanpa tipe MIME
      await api(`/api/sound-settings/${card.kind}`, { method: 'PUT', body: { name: file.name, dataUrl } });
      setCustomSound(card.kind, dataUrl);
      setSounds((s) => ({ ...s, [card.kind]: { name: file.name, dataUrl } }));
      playAttendanceSound(card.kind === 'success', card.kind === 'success' ? 'Uji Coba Berhasil' : 'Uji Coba Gagal');
      window.alert(`✅ File Suara Berhasil Disimpan!\n\nFile "${file.name}" aktif untuk notifikasi di semua perangkat.`);
    } catch (err) {
      window.alert(err.message);
    } finally {
      setBusy(false);
    }
  };
  const reset = async (card) => {
    try {
      await api(`/api/sound-settings/${card.kind}`, { method: 'DELETE' });
      setCustomSound(card.kind, null);
      setSounds((s) => ({ ...s, [card.kind]: null }));
      window.alert('Suara telah dikembalikan ke file resmi bawaan sistem: suara absen-berhasil.mpeg & suara absen-gagal.mpeg.');
    } catch (err) { window.alert(err.message); }
  };
  const toggleVoice = (on) => { setVoice(on); try { localStorage.setItem('wfm_sound_voice_enabled', on ? 'true' : 'false'); } catch { /* mode privat */ } };

  return (
    <BodyPortal>
      <div id="audio-settings-modal" className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true" aria-labelledby="audio-settings-title">
        <div className="bg-white rounded-3xl max-w-xl w-full p-6 space-y-5 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto custom-scroll">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <h3 id="audio-settings-title" className="font-black text-base text-slate-900 tracking-tight">Pengaturan Suara Notifikasi</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-800 border border-slate-300 uppercase">Khusus Admin</span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Kelola nada notifikasi resmi sistem untuk pemindaian presensi karyawan</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Tutup" className="text-slate-400 hover:text-slate-700 p-2 rounded-xl hover:bg-slate-100 transition"><X className="w-5 h-5" /></button>
          </div>

          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/90 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-900">Suara Resmi Bawaan Sistem Aktif Langsung</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300">Siap Digunakan</span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">Sistem secara otomatis telah terhubung dengan file suara resmi di folder:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
              {CARDS.map((c) => <div key={c.kind} className="p-2.5 rounded-xl bg-white border border-slate-200 text-slate-800 flex items-center gap-2"><span className="truncate">{c.file}</span></div>)}
            </div>
          </div>

          <div className="space-y-3.5">
            {CARDS.map((c) => {
              const custom = sounds?.[c.kind];
              return (
                <div key={c.kind} className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <span className="text-xs font-black text-slate-900 block">{c.title}</span>
                      <p className="text-[11px] text-slate-500 mt-0.5">{c.desc}</p>
                    </div>
                    <span id={`audio-${c.short}-status`} className={STATUS}>{custom ? `Kustom: ${custom.name}` : 'Bawaan Folder'}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    <button type="button" onClick={() => playAttendanceSound(c.kind === 'success', c.kind === 'success' ? 'Uji Coba Berhasil' : 'Uji Coba Gagal')} className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-2xs"><span>{c.test}</span></button>
                    <label className={`cursor-pointer px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition shadow-2xs${busy ? ' opacity-50 pointer-events-none' : ''}`}>
                      <span>Ganti File Kustom</span>
                      <input type="file" id={`audio-file-${c.short}-input`} accept="audio/*" onChange={(e) => upload(c, e)} className="sr-only" />
                    </label>
                    <button type="button" onClick={() => reset(c)} className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition shadow-2xs" title="Kembalikan ke file suara bawaan folder"><span>Reset Bawaan</span></button>
                  </div>
                  <div id={`audio-${c.short}-filename`} className="text-[11px] font-mono text-slate-800 font-semibold truncate pt-0.5">{sounds ? (custom ? `File kustom aktif: ${custom.name}` : `File resmi sistem: ${c.file}`) : ''}</div>
                </div>
              );
            })}

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-black text-slate-800 block">Sebutkan Nama Karyawan (AI Voice Indonesia)</span>
                <p className="text-[11px] text-slate-500">Menyebutkan konfirmasi nama karyawan setelah nada notifikasi berbunyi</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" id="toggle-voice-tts" checked={voice} onChange={(e) => toggleVoice(e.target.checked)} aria-label="Sebutkan nama karyawan" className="sr-only peer" />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-slate-900" />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={onClose} className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-black text-xs rounded-xl transition shadow-xs"><span>Selesai &amp; Terapkan</span></button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
