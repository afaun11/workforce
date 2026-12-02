// Kartu "Cadangan & Ekspor Data" di Pengaturan (Admin/Manager). Pengganti kartu "Cadangan Manual" + modal
// Google Sheet kode live: Excel 3-Sheet (Admin/Manager) dan cadangan .json (Admin). Hanya unduh, tanpa impor.
import { useState } from 'react';
import { downloadExcel3Sheet, downloadFullBackup } from '../../lib/backupExport.js';

const BTN = 'w-full py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center disabled:opacity-60 disabled:cursor-wait';

export default function BackupCard({ session, isAdmin }) {
  const allowed = session.allowedWarehouses ?? [session.warehouse];
  const [scope, setScope] = useState('CURRENT');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }

  const run = async (kind) => {
    setBusy(kind);
    setMsg(null);
    try {
      if (kind === 'excel') {
        const r = await downloadExcel3Sheet(scope, session.warehouse);
        setMsg(r
          ? { ok: true, text: `Berkas Excel berhasil diunduh: ${r.file} — ${r.sheets.join(', ')}.` }
          : { ok: false, text: 'Belum ada data absensi, pengajuan, atau lembur untuk diekspor.' });
      } else {
        const r = await downloadFullBackup(scope, session.warehouse);
        setMsg({ ok: true, text: `Cadangan berhasil diunduh: ${r.file} (${r.counts.join('; ')}). Simpan berkas ini di tempat aman.` });
      }
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy('');
    }
  };

  return (
    <div id="backup-export-card" className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
      <div className="pb-3 border-b border-slate-100 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-extrabold text-sm text-slate-900">Cadangan &amp; Ekspor Data</h3>
          <p className="text-[11px] text-slate-500">Unduh rekap Excel untuk HRD/Payroll atau cadangan database ke komputer Anda</p>
        </div>
        {allowed.length > 1 && (
          <select id="backup-target-wh" value={scope} onChange={(e) => setScope(e.target.value)} className="h-9 px-3 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 bg-white">
            <option value="CURRENT">Gudang Aktif ({session.warehouse})</option>
            <option value="ALL">Semua Gudang (MBI &amp; MAI)</option>
            {allowed.map((wh) => <option key={wh} value={wh}>Gudang {wh}</option>)}
          </select>
        )}
      </div>

      <div className={`grid grid-cols-1 ${isAdmin ? 'sm:grid-cols-2' : ''} gap-2.5`}>
        <button type="button" id="btn-download-excel-3sheet" disabled={!!busy} onClick={() => run('excel')} className={`${BTN} bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 shadow-xs`} title="Unduh 1 file Excel (.xlsx) berisi 3 sheet: RECORD ABSEN, REKAP PENGAJUAN, REKAP LEMBUR">
          <span>{busy === 'excel' ? 'Menyiapkan Excel...' : 'Download Excel 3-Sheet'}</span>
        </button>
        {isAdmin && (
          <button type="button" id="btn-export-db-json" disabled={!!busy} onClick={() => run('json')} className={`${BTN} bg-slate-100 hover:bg-slate-200 text-slate-800`}>
            <span>{busy === 'json' ? 'Menyiapkan cadangan...' : 'Ekspor Cadangan Database (.json)'}</span>
          </button>
        )}
      </div>

      <p className="text-[11px] text-slate-500 leading-relaxed">
        Excel berisi sheet <b>RECORD ABSEN</b>, <b>REKAP PENGAJUAN</b> dan <b>REKAP LEMBUR</b>.
        {isAdmin && <> Cadangan .json berisi data karyawan, absensi, pengajuan &amp; lembur <b>tanpa kata sandi</b>; hanya untuk disimpan (tidak bisa diimpor kembali dari aplikasi).</>}
      </p>

      {msg && (
        <div role="status" className={`p-3 rounded-2xl text-xs font-bold ${msg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>{msg.text}</div>
      )}
    </div>
  );
}
