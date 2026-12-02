// "Pilih Titik di Peta" — atur titik GPS gudang + radius presensi dengan peta (Leaflet + OpenStreetMap).
// Komponen ini dimuat terpisah (React.lazy) supaya Leaflet hanya diunduh saat modal dibuka.
// Ketuk peta / geser pin = pindah titik; slider = radius (lingkaran di peta). Server memvalidasi ulang semuanya.
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../../styles/map.css';
import { Crosshair, ExternalLink, X } from 'lucide-react';
import BodyPortal from '../BodyPortal.jsx';
import { api } from '../../lib/api.js';
import { distanceMeters, parseCoordinates } from '../../lib/geo.js';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'; // izinkan di CSP img-src
const R_MIN = 10;
const R_MAX = 1000;
const SLIDER_MAX = 500;

const round7 = (n) => Math.round(n * 1e7) / 1e7;

export default function MapPickerModal({ wh, warehouse, onClose, onSaved }) {
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const [point, setPoint] = useState({ lat: Number(wh.lat), lng: Number(wh.lng) });
  const [radius, setRadius] = useState(Number(wh.radius) || 30);
  const [paste, setPaste] = useState('');
  const [note, setNote] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);

  // Peta dibuat sekali; titik & radius berikutnya disinkronkan oleh effect di bawah.
  useEffect(() => {
    const start = { lat: Number(wh.lat), lng: Number(wh.lng) };
    const map = L.map(boxRef.current, { zoomControl: true, attributionControl: true }).setView([start.lat, start.lng], 18);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    const icon = L.divIcon({ className: 'wfm-map-pin', iconSize: [26, 26], iconAnchor: [13, 13] });
    const marker = L.marker([start.lat, start.lng], { draggable: true, icon, keyboard: false }).addTo(map);
    const circle = L.circle([start.lat, start.lng], { radius: Number(wh.radius) || 30, color: '#0f172a', weight: 2, fillColor: '#14b8a6', fillOpacity: 0.18 }).addTo(map);
    marker.on('drag', (e) => circle.setLatLng(e.latlng));
    marker.on('dragend', (e) => { const p = e.target.getLatLng(); setPoint({ lat: round7(p.lat), lng: round7(p.lng) }); });
    map.on('click', (e) => setPoint({ lat: round7(e.latlng.lat), lng: round7(e.latlng.lng) }));
    mapRef.current = map; markerRef.current = marker; circleRef.current = circle;
    const t = setTimeout(() => map.invalidateSize(), 120); // ukuran modal baru final setelah render
    return () => { clearTimeout(t); map.remove(); mapRef.current = null; };
  }, [wh.lat, wh.lng, wh.radius]);

  useEffect(() => {
    markerRef.current?.setLatLng([point.lat, point.lng]);
    circleRef.current?.setLatLng([point.lat, point.lng]);
  }, [point]);
  useEffect(() => { if (radius >= R_MIN && radius <= R_MAX) circleRef.current?.setRadius(radius); }, [radius]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const fitCircle = (p) => { if (mapRef.current && circleRef.current) mapRef.current.fitBounds(L.latLng(p.lat, p.lng).toBounds(Math.max(radius, 20) * 2.4)); };

  const useMyLocation = () => {
    if (!navigator.geolocation) { setNote({ ok: false, text: 'Fitur GPS tidak didukung di browser ini.' }); return; }
    setNote({ ok: true, text: 'Membaca lokasi HP / laptop...' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: round7(pos.coords.latitude), lng: round7(pos.coords.longitude) };
        setPoint(p); fitCircle(p);
        setNote({ ok: true, text: `Titik dipindah ke lokasi Anda (akurasi ±${Math.round(pos.coords.accuracy || 0)} m). Geser pin bila perlu.` });
      },
      (err) => setNote({ ok: false, text: `Gagal membaca GPS: ${err.message}. Pastikan izin lokasi aktif.` }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  const applyPaste = () => {
    const p = parseCoordinates(paste);
    if (!p) { setNote({ ok: false, text: 'Format tidak dikenali. Tempel "-6.263295, 106.877066" atau link Google Maps.' }); return; }
    const q = { lat: round7(p.lat), lng: round7(p.lng) };
    setPoint(q); fitCircle(q); setPaste('');
    setNote({ ok: true, text: `Titik dipindah ke ${q.lat}, ${q.lng}.` });
  };

  const moved = distanceMeters(Number(wh.lat), Number(wh.lng), point.lat, point.lng);
  const radiusOk = Number.isInteger(radius) && radius >= R_MIN && radius <= R_MAX;

  const save = async () => {
    if (!radiusOk) { setNote({ ok: false, text: `Radius harus ${R_MIN}–${R_MAX} meter.` }); return; }
    const msg = `Simpan titik & radius GPS Gudang ${warehouse}?\n\n• Titik baru: ${point.lat}, ${point.lng}${moved > 0 ? ` (bergeser ${moved} m dari titik lama)` : ' (tidak berubah)'}\n• Radius: ${radius} meter\n\nBerlaku langsung untuk semua scan absensi.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      const d = await api('/api/warehouses/current/location', { method: 'PUT', body: { lat: point.lat, lng: point.lng, radius } });
      onSaved(d.warehouse);
    } catch (err) {
      setNote({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 focus:outline-none';
  return (
    <BodyPortal>
      <div id="map-picker-modal" className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur flex items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="map-picker-title">
        <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 max-h-[96vh] flex flex-col overflow-hidden">
          <div className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b border-slate-100">
            <div>
              <h3 id="map-picker-title" className="font-extrabold text-sm text-slate-900">Pilih Titik &amp; Radius GPS di Peta — Gudang {warehouse}</h3>
              <p className="text-[11px] text-slate-500">Ketuk peta atau geser pin ke lokasi gudang, lalu atur radius. Lingkaran = area yang boleh scan absen.</p>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Tutup"><X className="w-5 h-5" aria-hidden="true" /></button>
          </div>

          <div className="overflow-y-auto">
            <div className="relative">
              <div ref={boxRef} className="wfm-map h-[42vh] sm:h-[380px] w-full bg-slate-100" />
              <button type="button" onClick={useMyLocation} className="absolute right-3 bottom-6 z-[500] h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-bold border border-slate-300 shadow-md inline-flex items-center gap-1.5">
                <Crosshair className="w-4 h-4" aria-hidden="true" /> Lokasi Saya
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="map-lat" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Latitude</label>
                  <input id="map-lat" type="number" step="0.0000001" value={point.lat} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setPoint((p) => ({ ...p, lat: v })); }} onBlur={() => fitCircle(point)} className={input} />
                </div>
                <div>
                  <label htmlFor="map-lng" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Longitude</label>
                  <input id="map-lng" type="number" step="0.0000001" value={point.lng} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setPoint((p) => ({ ...p, lng: v })); }} onBlur={() => fitCircle(point)} className={input} />
                </div>
              </div>

              <div>
                <label htmlFor="map-paste" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Tempel koordinat / link Google Maps</label>
                <div className="flex gap-2">
                  <input id="map-paste" type="text" value={paste} onChange={(e) => setPaste(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyPaste(); } }} placeholder="-6.263295, 106.877066  atau  https://maps.google.com/..." className={`${input} font-sans`} />
                  <button type="button" onClick={applyPaste} className="h-9 px-3.5 shrink-0 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold border border-slate-200">Pakai</button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 mb-1">
                  <label htmlFor="map-radius" className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Radius Presensi</label>
                  <div className="flex items-center gap-1.5">
                    <input type="number" min={R_MIN} max={R_MAX} step="1" aria-label="Radius dalam meter" value={radius} onChange={(e) => setRadius(Math.round(Number(e.target.value)) || 0)} className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-black text-right" />
                    <span className="text-xs font-bold text-slate-600">meter</span>
                  </div>
                </div>
                <input id="map-radius" type="range" min={R_MIN} max={SLIDER_MAX} step="5" value={Math.min(radius, SLIDER_MAX)} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-slate-900" />
                <div className="flex justify-between text-[10px] text-slate-400 font-semibold"><span>{R_MIN} m</span><span>{SLIDER_MAX} m (ketik sampai {R_MAX} m)</span></div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-700 space-y-1">
                <div>• Titik dipilih: <b className="font-mono">{point.lat}, {point.lng}</b>{moved > 0 && <> — bergeser <b>{moved} m</b> dari titik lama</>}</div>
                <div>• Staf hanya bisa scan bila HP-nya berjarak maksimal <b>{radiusOk ? radius : '-'} meter</b> dari titik ini (tanpa toleransi tambahan).</div>
                <a href={`https://www.google.com/maps?q=${point.lat},${point.lng}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-teal-700 hover:underline">
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Cek titik ini di Google Maps
                </a>
              </div>

              {note && <div role="status" className={`p-3 rounded-xl text-xs font-bold ${note.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>{note.text}</div>}
            </div>
          </div>

          <div className="flex items-center gap-2 p-4 sm:p-5 border-t border-slate-100">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 transition">Batal</button>
            <button type="button" onClick={save} disabled={busy} className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs rounded-xl transition shadow-xs disabled:opacity-60">{busy ? 'Menyimpan...' : 'Simpan Titik & Radius'}</button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
