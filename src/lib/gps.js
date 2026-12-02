// Posisi GPS HP — port preloadGPSLocation() / verifyGPSLocation() dari legacy/index.html.
// HP hanya MENGAMBIL koordinat; keputusan dalam/luar radius dibuat server (attendance.js checkGps).
// Cache posisi 15 detik (kode live 1 Des 2026; dulu 2 menit) — posisi lama tidak lagi dipakai saat petugas
// sudah berpindah. Cache dibuang saat titik/radius gudang berubah (setGpsTarget).

const CACHE_MS = 15 * 1000;
const OPTIONS = { enableHighAccuracy: true, timeout: 5000, maximumAge: 15000 };
let cache = null;
let pending = null;
let target = null; // { lat, lng, allowed } titik gudang aktif

/** getDistanceMeters() — sama dengan server. */
function distance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a = Math.sin(((lat2 - lat1) * Math.PI) / 360) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(((lon2 - lon1) * Math.PI) / 360) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/** Titik gudang untuk aturan cache (aplikasi lama: hanya posisi DALAM radius yang di-cache). */
export function setGpsTarget(t) {
  target = t && Number.isFinite(t.lat) && Number.isFinite(t.lng) ? t : null;
  cache = null;
}

const ERRORS = {
  1: 'Izin GPS ditolak. Klik ikon gembok / setelan di URL browser dan Izinkan Akses Lokasi (GPS).',
  2: 'Sinyal GPS tidak ditemukan. Pastikan Lokasi HP aktif dalam mode Akurasi Tinggi.',
  3: 'Permintaan GPS timeout. Silakan coba scan kembali.',
};

function read() {
  if (pending) return pending;
  pending = new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ error: 'Browser ini tidak mendukung fitur GPS Geolocation.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0), at: Date.now() };
        // "Jangan cache kegagalan!": simpan hanya bila dalam radius gudang (bila titik gudang diketahui)
        cache = !target || distance(fix.lat, fix.lng, target.lat, target.lng) <= target.allowed ? fix : null;
        resolve(fix);
      },
      (err) => resolve({ error: ERRORS[err?.code] || 'GPS lokasi HP wajib diaktifkan saat ingin absen!' }),
      OPTIONS,
    );
  }).finally(() => {
    pending = null;
  });
  return pending;
}

/** Buang cache — dipanggil saat server menolak karena di luar radius (aplikasi lama: "Jangan cache kegagalan!"). */
export function clearGpsCache() {
  cache = null;
}

/** Ambil posisi di latar belakang (saat layar dibuka / kamera aktif). */
export function preloadGps() {
  read().catch(() => {});
}

/** Posisi untuk satu scan: pakai cache < 2 menit (lalu segarkan di latar belakang), atau baca baru. */
export async function currentGps() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    setTimeout(preloadGps, 100);
    return cache;
  }
  return read();
}
