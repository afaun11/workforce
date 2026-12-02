// Layar Kartu ID Karyawan — markup dari legacy/index.html (#view-idcard baris 2769-2898, #all-idcards-modal,
// #manual-gps-modal). Perilaku: populateDropdownEmployees(), renderSelectedIDCard(), downloadIDCardImage(),
// printCard('idcard'), openAllIDCardsA4Modal(), downloadAllIndividualCardsZIP(), downloadAllIndividualCardsSequentially(),
// printAllIDCardsA4(), changeWarehouseGPSRadius(), checkLiveGPSDistance(), calibrateCurrentWarehouseGPS(),
// openManualGPSModal(). Sejak 2 Des 2026 titik GPS bisa diubah (peta / input manual / lokasi HP) — server memvalidasi.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MapPin, X } from 'lucide-react';
import JSZip from 'jszip';
import { api } from '../lib/api.js';
import { useCapability } from '../lib/capability.js';
import { cardFileName, downloadHref, generateIDCardCanvas, qrDataUrl } from '../lib/idcard.js';
import { IdCardExport, IdCardPreview, IdCardPrint } from '../components/idcard/IdCards.jsx';
import EmployeeFormModal from '../components/employees/EmployeeFormModal.jsx';
import BodyPortal from '../components/BodyPortal.jsx';

const MapPickerModal = lazy(() => import('../components/gps/MapPickerModal.jsx')); // Leaflet hanya dimuat saat dibuka
const OFFICIAL_POINT = { MBI: { lat: -6.263295, lng: 106.877066 }, MAI: { lat: -6.217808, lng: 106.889398 } };

const RADIUS = [[15, 'Ultra Ketat'], [30, 'Ketat'], [50, 'Sedang'], [75, 'Luas'], [100, 'Rekomendasi Pabrik'], [150, 'Area Kompleks'], [200, 'Area Sangat Luas'], [300, 'Kawasan Industri'], [500, 'Bebas Halangan']];
const BTN_DARK = 'h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center';
const BTN_LIGHT = 'h-9 px-4 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center';
const TAB_ON = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-white text-slate-900 shadow-xs transition flex items-center gap-1.5';
const TAB_OFF = 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition flex items-center gap-1.5';

function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a = Math.sin(((lat2 - lat1) * Math.PI) / 360) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(((lon2 - lon1) * Math.PI) / 360) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}
const getPosition = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) reject(new Error('Fitur GPS tidak didukung di browser ini.'));
  else navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
});

/** Tunggu QR semua kartu siap lalu cetak (aplikasi lama: setTimeout lalu window.print()). */
async function printWhenReady(users, setPrint, content) {
  await Promise.all(users.map((u) => qrDataUrl(u.nik)));
  setPrint(content);
  setTimeout(() => window.print(), 300);
}

export default function IdCardView({ session, initialNik }) {
  const warehouse = session.warehouse;
  const can = useCapability(session);
  const canSingle = can('perm_idcard_single');
  const canBatch = can('perm_idcard_batch_a4');
  const canEdit = can('perm_emp_edit');
  const [employees, setEmployees] = useState(null);
  const [tick, setTick] = useState(0);
  const [nik, setNik] = useState(initialNik || '');
  const [wh, setWh] = useState(null);
  const [gpsModal, setGpsModal] = useState(false);
  const [mapModal, setMapModal] = useState(false);
  const [allModal, setAllModal] = useState(false);
  const [allTab, setAllTab] = useState('individual');
  const [search, setSearch] = useState('');
  const [zipBusy, setZipBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [print, setPrint] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/employees', { signal: ctrl.signal })
      .then((d) => setEmployees(d.employees.map((e) => ({ ...e, warehouse }))))
      .catch((err) => err?.name !== 'AbortError' && setEmployees((e) => e ?? []));
    api('/api/warehouses/current', { signal: ctrl.signal }).then((d) => setWh(d.warehouse)).catch(() => {});
    return () => ctrl.abort();
  }, [warehouse, tick]);

  useEffect(() => {
    const after = () => setPrint(null);
    window.addEventListener('afterprint', after);
    return () => window.removeEventListener('afterprint', after);
  }, []);

  const list = useMemo(() => employees ?? [], [employees]);
  // renderSelectedIDCard(): NIK terpilih, atau karyawan pertama; kosong = kartu contoh
  const selected = list.find((u) => u.nik.toUpperCase() === String(nik).toUpperCase()) || list[0]
    || { name: 'Belum Ada Karyawan', nik: `${warehouse}26-001`, dept: 'Warehouse Staff', warehouse };

  const downloadOne = useCallback(async (u) => {
    const canvas = await generateIDCardCanvas(u);
    downloadHref(canvas.toDataURL('image/png'), cardFileName(u));
  }, []);

  const zipAll = async () => {
    if (!list.length) return;
    setZipBusy(true);
    try {
      const zip = new JSZip();
      const folder = zip.folder(`ID_Cards_${warehouse}`);
      for (const u of list) {
        const canvas = await generateIDCardCanvas(u);
        folder.file(cardFileName(u), canvas.toDataURL('image/png').split(',')[1], { base64: true });
      }
      const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }));
      downloadHref(url, `Semua_ID_Card_Karyawan_Gudang_${warehouse}.zip`);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      window.alert(`✅ Sukses! File ZIP berisi ${list.length} ID Card Karyawan Gudang ${warehouse} berhasil didownload.`);
    } catch {
      window.alert('Gagal mengemas ZIP. Silakan gunakan tombol "Download 1 per 1".');
    } finally {
      setZipBusy(false);
    }
  };

  const oneByOne = async () => {
    let n = 0;
    for (const u of list) {
      await downloadOne(u);
      n++;
      await new Promise((r) => setTimeout(r, 200));
    }
    window.alert(`✅ Berhasil mendownload ${n} file kartu ID individual karyawan!`);
  };

  const printSingle = () => printWhenReady([selected], setPrint, (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '80vh', padding: '15mm 0' }}><IdCardPreview user={selected} /></div>
  ));
  const printA4 = () => {
    const pages = [];
    for (let i = 0; i < list.length; i += 9) pages.push(list.slice(i, i + 9));
    printWhenReady(list, setPrint, pages.map((p) => (
      <div key={p[0].id} className="a4-sheet">{p.map((u) => <IdCardPrint key={u.id} user={u} />)}</div>
    )));
  };

  // ---- GPS ----
  const saveRadius = async (radius) => {
    try {
      const d = await api('/api/warehouses/current/radius', { method: 'PUT', body: { radius: Number(radius) } });
      setWh(d.warehouse);
      return d.warehouse;
    } catch (err) {
      window.alert(err.message);
      return null;
    }
  };
  const saveLocation = async (body) => {
    try {
      const d = await api('/api/warehouses/current/location', { method: 'PUT', body });
      setWh(d.warehouse);
      return d.warehouse;
    } catch (err) {
      window.alert(err.message);
      return null;
    }
  };
  const savedMsg = (w) => `✅ Titik & radius GPS Gudang ${warehouse} berhasil disimpan!\n\n• Titik: ${Number(w.lat).toFixed(6)}, ${Number(w.lng).toFixed(6)}\n• Radius: ${w.radius} Meter\n• Seluruh HP Scanner langsung memakai pengaturan baru.`;
  const onRadius = async (value) => {
    const w = await saveRadius(value);
    if (w) window.alert(`✅ Jarak radius validasi GPS Gudang ${warehouse} berhasil diubah menjadi ${w.radius} Meter.\n\n• Batas toleransi presensi staf di Gudang ${warehouse} kini maksimal ${w.radius} Meter.\n• Seluruh perangkat HP Scanner otomatis memakai radius baru.`);
  };
  const checkDistance = async () => {
    try {
      const pos = await getPosition();
      const { latitude: lat, longitude: lng } = pos.coords;
      const dist = distanceMeters(lat, lng, wh.lat, wh.lng);
      const acc = Math.round(pos.coords.accuracy || 0);
      const max = wh.radius; // sama dengan server: radius ketat, tanpa toleransi tambahan
      let msg = `📍 HASIL PENGECEKAN JARAK GPS:\n\n• Titik Lokasi HP Anda: ${lat.toFixed(6)}, ${lng.toFixed(6)}\n• Titik Gudang ${warehouse}: ${wh.lat.toFixed(6)}, ${wh.lng.toFixed(6)}\n• Batas Radius Resmi: ${wh.radius} Meter (tanpa toleransi tambahan)\n• Jarak Fisik ke Gudang: ${dist} meter (akurasi GPS HP ±${acc} m)\n\n`;
      msg += dist <= max
        ? `✅ STATUS: DALAM RADIUS (BISA SCAN ABSEN)\nPosisi Anda memenuhi syarat untuk melakukan presensi di Gudang ${warehouse}.`
        : `⛔ STATUS: DI LUAR RADIUS (LEBIH ${dist - max} METER)\nAnda berada di luar batas maksimal ${max} meter dari Gudang ${warehouse}. Silakan mendekat ke area gudang untuk melakukan scan presensi.`;
      window.alert(msg);
    } catch (err) {
      window.alert(`Gagal membaca GPS: ${err.message}\nPastikan izin lokasi aktif di pengaturan browser HP.`);
    }
  };
  // "Daftarkan GPS": jadikan posisi HP saat ini sebagai titik gudang (radius tetap). Lakukan di dalam gudang.
  const calibrate = async () => {
    try {
      const pos = await getPosition();
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      const acc = Math.round(accuracy || 0);
      const dist = distanceMeters(lat, lng, wh.lat, wh.lng);
      const warn = acc > 30 ? `\n\n⚠ Akurasi GPS HP masih ±${acc} m (kurang presisi). Sebaiknya tunggu sebentar di area terbuka lalu coba lagi, atau pakai "Pilih di Peta".` : '';
      if (!window.confirm(`📍 DAFTARKAN POSISI HP SEBAGAI TITIK GPS GUDANG ${warehouse}?\n\n• Posisi HP Anda: ${lat.toFixed(6)}, ${lng.toFixed(6)} (akurasi ±${acc} m)\n• Titik lama: ${Number(wh.lat).toFixed(6)}, ${Number(wh.lng).toFixed(6)} (bergeser ${dist} m)\n• Radius tetap: ${wh.radius} Meter${warn}`)) return;
      const w = await saveLocation({ lat, lng, radius: wh.radius });
      if (w) window.alert(savedMsg(w));
    } catch (err) {
      window.alert(`Gagal membaca GPS: ${err.message}\nPastikan izin lokasi browser HP aktif.`);
    }
  };

  const shownCards = list.filter((u) => !search || `${u.name} ${u.nik} ${u.dept}`.toLowerCase().includes(search.toLowerCase()));
  const pages = [];
  for (let i = 0; i < list.length; i += 9) pages.push(list.slice(i, i + 9));

  return (
    <div id="view-idcard" className="view-panel space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight">Kartu Identitas Karyawan (ID Card CR80)</h2>
          <p className="text-xs text-slate-500 mt-0.5">Ukuran kartu disesuaikan standar ID Card resmi (CR80: 54mm × 85.6mm) dengan Barcode Code128</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canBatch && (
            <button type="button" id="btn-open-all-idcards-modal" onClick={() => { if (!list.length) { window.alert(`Tidak ada data karyawan di Gudang ${warehouse}`); return; } setSearch(''); setAllTab('individual'); setAllModal(true); }} className={BTN_DARK} title="Download Semua ID Card per Karyawan (ZIP / PNG) dan Cetak Lembar A4">
              <span>Download Semua ID Card (ZIP)</span>
            </button>
          )}
          <select id="idcard-select-emp" aria-label="Pilih karyawan" value={selected.nik} onChange={(e) => setNik(e.target.value)} className="h-9 px-3.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 shadow-xs focus:outline-none">
            {list.length === 0
              ? <option value={selected.nik}>-- Belum Ada Karyawan di Gudang {warehouse} --</option>
              : list.map((u) => <option key={u.id} value={u.nik}>{u.name} ({u.nik}) - {(u.dept || 'STAFF').trim().toUpperCase()}</option>)}
          </select>
          {canEdit && (
            <button type="button" id="btn-edit-emp-from-idcard" onClick={() => (list.length ? setEditing(selected) : window.alert('Silakan pilih karyawan terlebih dahulu.'))} className={BTN_LIGHT} title="Edit Departemen / Data Karyawan yang sedang dipilih">Edit Karyawan</button>
          )}
          {canSingle && (
            <>
              <button type="button" id="btn-download-idcard-png" onClick={() => downloadOne(selected)} className={BTN_DARK} title="Download gambar PNG kartu ID">Download ID Card (PNG)</button>
              <button type="button" id="btn-print-idcard-single" onClick={printSingle} className={BTN_LIGHT}>Cetak ID Card</button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center justify-center p-8 bg-slate-200/60 rounded-3xl border border-slate-200">
        <span className="text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-4">Preview ID Card Karyawan (Standar CR80)</span>
        <IdCardPreview user={selected} />
      </div>

      {wh?.canEdit && (
        <div id="gps-config-box" className="w-full bg-white rounded-3xl border border-slate-200 p-6 shadow-xs flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h4 className="font-extrabold text-sm text-slate-900 uppercase tracking-wider">Titik Koordinat &amp; Radius GPS Presensi</h4>
            </div>
            <p className="text-xs text-slate-500">
              Gudang Aktif: <span id="lbl-registered-wh" className="font-bold text-slate-800">Gudang {warehouse}</span>
              {' '}• Titik: <span id="lbl-registered-coords" className="font-mono font-bold text-slate-800">{Number(wh.lat).toFixed(6)}, {Number(wh.lng).toFixed(6)}</span>
              {' '}• Radius Aktif: <span id="lbl-registered-radius" className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200 font-extrabold text-xs">{wh.radius} METER</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              <label htmlFor="select-gps-radius" className="text-xs font-bold text-slate-700 whitespace-nowrap">Pilih Radius:</label>
              <select id="select-gps-radius" value={String(wh.radius)} onChange={(e) => onRadius(e.target.value)} className="h-8 px-2.5 bg-white border border-slate-300 rounded-lg text-xs font-black text-slate-800 focus:outline-none cursor-pointer">
                {!RADIUS.some(([m]) => m === Number(wh.radius)) && <option value={String(wh.radius)}>{wh.radius} Meter (Kustom)</option>}
                {RADIUS.map(([m, label]) => <option key={m} value={m}>{m} Meter ({label})</option>)}
              </select>
            </div>
            <button type="button" id="btn-open-map-picker" onClick={() => setMapModal(true)} className="h-9 px-3.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 shadow-xs"><MapPin className="w-4 h-4" aria-hidden="true" /><span>Pilih di Peta</span></button>
            <button type="button" onClick={checkDistance} className="h-9 px-3.5 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-bold transition flex items-center justify-center border border-slate-300 shadow-2xs"><span>Cek Jarak GPS</span></button>
            <button type="button" onClick={calibrate} className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center shadow-xs"><span>Daftarkan GPS</span></button>
            <button type="button" onClick={() => setGpsModal(true)} className="h-9 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition border border-slate-200">Input Manual</button>
          </div>
        </div>
      )}

      {gpsModal && wh && <ManualGpsModal wh={wh} warehouse={warehouse} onClose={() => setGpsModal(false)} onSave={async (b) => { const w = await saveLocation(b); if (w) { setGpsModal(false); window.alert(savedMsg(w)); } }} />}
      {mapModal && wh && (
        <Suspense fallback={<BodyPortal><div className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center text-white text-xs font-bold">Memuat peta...</div></BodyPortal>}>
          <MapPickerModal wh={Number.isFinite(wh.lat) && Number.isFinite(wh.lng) ? wh : { ...wh, ...(OFFICIAL_POINT[warehouse] ?? { lat: -6.2, lng: 106.85 }) }} warehouse={warehouse} onClose={() => setMapModal(false)} onSaved={(w) => { setWh(w); setMapModal(false); window.alert(savedMsg(w)); }} />
        </Suspense>
      )}

      {allModal && (
        <BodyPortal>
        <div id="all-idcards-modal" className="fixed inset-0 z-50 bg-slate-900/85 backdrop-blur flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true" aria-labelledby="all-idcards-title">
          <div className="bg-white rounded-3xl max-w-5xl w-full p-4 sm:p-6 space-y-4 shadow-2xl border border-slate-200 max-h-[95vh] flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 flex-shrink-0">
              <div>
                <h3 id="all-idcards-title" className="font-black text-sm sm:text-base text-slate-900 flex items-center gap-2 flex-wrap">
                  <span>Download Semua ID Card Karyawan</span>
                  <span id="all-idcards-badge" className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-slate-100 text-slate-800 border border-slate-300">Gudang {warehouse}</span>
                </h3>
                <p id="all-idcards-desc" className="text-xs text-slate-500">Terdapat {list.length} Kartu Karyawan • Standar CR80 (54mm × 85.6mm) • Teks Nama, Departemen &amp; Barcode Sangat Jelas</p>
              </div>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                <button id="btn-zip-all-idcards" type="button" onClick={zipAll} disabled={zipBusy} className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-sm" title="Download semua file PNG kartu ID karyawan dalam 1 file ZIP">
                  <span>{zipBusy ? `Mengemas ZIP (${list.length} Kartu)...` : 'Download ZIP Semua (PNG)'}</span>
                </button>
                <button type="button" onClick={oneByOne} className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition shadow-sm" title="Download file PNG satu per satu ke browser"><span>Download 1 per 1</span></button>
                <button type="button" onClick={printA4} className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition shadow-sm" title="Cetak atau Simpan PDF Lembar A4 (9 kartu per lembar)"><span>Cetak A4 (PDF)</span></button>
                <button type="button" onClick={() => setAllModal(false)} className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100" aria-label="Tutup"><X className="w-5 h-5" aria-hidden="true" /></button>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-shrink-0">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200" role="tablist">
                <button type="button" role="tab" aria-selected={allTab === 'individual'} id="tab-btn-individual" onClick={() => setAllTab('individual')} className={allTab === 'individual' ? TAB_ON : TAB_OFF}><span>Per 1 Karyawan (File Individual)</span></button>
                <button type="button" role="tab" aria-selected={allTab === 'a4'} id="tab-btn-a4" onClick={() => setAllTab('a4')} className={allTab === 'a4' ? TAB_ON : TAB_OFF}><span>Lembar Kertas A4 (Siap Potong)</span></button>
              </div>
              <div className="relative w-full sm:w-64">
                <input type="text" id="all-idcards-search" aria-label="Cari kartu" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama / NIK..." className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-slate-900 focus:outline-none" />
              </div>
            </div>
            {allTab === 'individual' ? (
              <div id="all-idcards-individual-container" className="flex-1 overflow-y-auto custom-scroll p-4 bg-slate-100 rounded-2xl">
                <div id="individual-cards-grid" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 justify-items-center">
                  {shownCards.map((u) => (
                    <div key={u.id} className="individual-card-box flex flex-col items-center gap-2.5 p-3 bg-white rounded-2xl border border-slate-200 shadow-2xs hover:shadow-md transition">
                      <IdCardExport user={u} />
                      <button type="button" onClick={() => downloadOne(u)} className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-2xs">
                        <Download className="w-3.5 h-3.5 text-teal-400" aria-hidden="true" /><span>Download PNG</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div id="all-idcards-preview-container" className="flex-1 overflow-y-auto custom-scroll p-4 bg-slate-100 rounded-2xl space-y-6 flex flex-col items-center">
                {pages.map((p, i) => (
                  <div key={p[0].id} className="w-full flex flex-col items-center space-y-2">
                    <div className="text-xs font-extrabold text-slate-500 flex items-center justify-between w-full max-w-[198mm] px-1">
                      <span>📄 Lembar A4 - Halaman {i + 1} dari {pages.length} ({p.length} Kartu)</span>
                      <span className="text-[10px] text-teal-700 bg-teal-50 px-2 py-0.5 rounded font-bold">Siap Cetak / Potong</span>
                    </div>
                    <div className="preview-a4-sheet a4-sheet-canvas-target" id={`preview-sheet-${i + 1}`}>
                      {p.map((u) => <IdCardPrint key={u.id} user={u} />)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </BodyPortal>
      )}

      {editing && (
        <EmployeeFormModal mode="edit" employee={editing} warehouse={warehouse} canAssignAdmin={session.user.role === 'admin'} onClose={() => setEditing(null)}
          onSaved={(res) => { setEditing(null); setNik(res.employee.nik); setTick((n) => n + 1); window.alert(`✅ Perubahan Data Berhasil Disimpan!\n\n• Nama: ${res.employee.name}\n• NIK: ${res.employee.nik}`); }} />
      )}

      {/* #printable-area harus anak langsung <body> agar aturan CSS cetak lama bekerja */}
      {createPortal(<div id="printable-area" className="hidden">{print}</div>, document.body)}
    </div>
  );
}

function ManualGpsModal({ wh, warehouse, onClose, onSave }) {
  const [f, setF] = useState({ lat: String(wh.lat), lng: String(wh.lng), radius: String(wh.radius) });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const official = OFFICIAL_POINT[warehouse];
  const input = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 focus:outline-none';
  const submit = (e) => {
    e.preventDefault();
    const lat = Number(f.lat); const lng = Number(f.lng); const radius = Number(f.radius);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) { window.alert('Latitude dan Longitude wajib berupa angka.'); return; }
    onSave({ lat, lng, radius });
  };
  return (
    <BodyPortal>
    <div id="manual-gps-modal" className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="gps-modal-title">
      <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 id="gps-modal-title" className="font-extrabold text-sm text-slate-900">Set Titik &amp; Radius GPS Gudang</h3>
            <p className="text-[11px] text-slate-500">Tentukan koordinat dan radius toleransi presensi</p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Tutup"><X className="w-5 h-5" aria-hidden="true" /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="gps-wh-name" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Gudang Aktif</label>
            <input type="text" id="gps-wh-name" readOnly value={`Gudang ${warehouse}`} className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700" />
          </div>
          <div>
            <label htmlFor="gps-input-lat" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Latitude (Lintang) *</label>
            <input type="number" step="any" id="gps-input-lat" required value={f.lat} onChange={set('lat')} className={input} />
          </div>
          <div>
            <label htmlFor="gps-input-lng" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Longitude (Bujur) *</label>
            <input type="number" step="any" id="gps-input-lng" required value={f.lng} onChange={set('lng')} className={input} />
          </div>
          <div>
            <label htmlFor="gps-input-radius" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">Radius Validasi GPS (meter) *</label>
            <input type="number" id="gps-input-radius" required min="10" max="1000" step="1" value={f.radius} onChange={set('radius')} className={input} />
            <p className="text-[10px] text-slate-500 mt-1">10–1000 meter. Contoh: 30 (ketat), 100 (rekomendasi gudang).</p>
          </div>
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-800 font-semibold space-y-1">
            <div>✓ Staf hanya bisa absen jika berada dalam jarak radius dari titik koordinat ini.</div>
            <div className="text-[10px] text-slate-500 font-normal">Titik resmi baku: <b>MBI (-6.263295, 106.877066)</b> &amp; <b>MAI (-6.217808, 106.889398)</b>.</div>
          </div>
          {official && (
            <div className="pt-1">
              <button type="button" onClick={() => setF((x) => ({ ...x, lat: String(official.lat), lng: String(official.lng) }))} className="w-full py-2.5 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-xs rounded-xl border border-teal-300 transition flex items-center justify-center gap-1.5 shadow-2xs">
                <MapPin className="w-4 h-4 text-teal-600" aria-hidden="true" />
                <span>Kembalikan ke Titik Resmi Baku (Google Maps)</span>
              </button>
            </div>
          )}
          <div className="flex items-center gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 transition">Batal</button>
            <button type="submit" className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs rounded-xl transition shadow-xs">Simpan Pengaturan</button>
          </div>
        </form>
      </div>
    </div>
    </BodyPortal>
  );
}
