// Fokus kamera scanner (ketuk untuk fokus). Memakai kontrol MediaStreamTrack yang tersedia di browser:
//  - Chrome / Android: focusMode ('continuous' | 'single-shot' | 'manual') + pointsOfInterest (titik fokus).
//  - Safari iOS belum membuka kontrol fokus ke web — di sana kamera tetap fokus otomatis (fungsi mengembalikan false).
// Semua panggilan aman: kalau tidak didukung, tidak ada yang berubah.

const RETURN_TO_CONTINUOUS_MS = 2500;
let backTimer = null;

export function videoTrack(video) {
  return video?.srcObject?.getVideoTracks?.()[0] ?? null;
}

function caps(track) {
  try {
    return track?.getCapabilities?.() ?? {};
  } catch {
    return {};
  }
}

async function apply(track, advanced) {
  try {
    await track.applyConstraints({ advanced: [advanced] });
    return true;
  } catch {
    return false;
  }
}

/** Saat kamera baru terbuka: nyalakan fokus otomatis terus-menerus bila kamera mendukung. */
export async function enableContinuousFocus(track) {
  if (!track) return false;
  const modes = caps(track).focusMode ?? [];
  return modes.includes('continuous') ? apply(track, { focusMode: 'continuous' }) : false;
}

/**
 * Titik ketuk (clientX/Y) -> koordinat 0..1 pada gambar kamera. Video memakai object-fit: cover, jadi sebagian gambar
 * terpotong; titik dihitung terhadap gambar penuh, bukan terhadap kotak tampilan.
 */
export function tapToFramePoint(video, clientX, clientY) {
  const r = video.getBoundingClientRect();
  const vw = video.videoWidth || r.width;
  const vh = video.videoHeight || r.height;
  const scale = Math.max(r.width / vw, r.height / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const x = (clientX - r.left + (dw - r.width) / 2) / dw;
  const y = (clientY - r.top + (dh - r.height) / 2) / dh;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  return { x: clamp(x), y: clamp(y) };
}

/** Fokus ke titik yang diketuk. true = perintah fokus diterima kamera; false = browser/kamera tidak mendukung. */
export async function focusAt(track, point) {
  if (!track) return false;
  const c = caps(track);
  const modes = c.focusMode ?? [];
  const supported = navigator.mediaDevices?.getSupportedConstraints?.() ?? {};
  const adv = {};
  if (supported.pointsOfInterest) adv.pointsOfInterest = [point];

  let ok = false;
  if (modes.includes('single-shot')) {
    ok = await apply(track, { ...adv, focusMode: 'single-shot' });
  } else if (modes.includes('manual') && modes.includes('continuous')) {
    // Tanpa single-shot: lepas lalu nyalakan lagi fokus otomatis supaya kamera mencari fokus ulang.
    await apply(track, { focusMode: 'manual' });
    ok = await apply(track, { ...adv, focusMode: 'continuous' });
  } else if (modes.includes('continuous')) {
    ok = await apply(track, { ...adv, focusMode: 'continuous' });
  } else if (adv.pointsOfInterest) {
    ok = await apply(track, adv);
  }

  clearTimeout(backTimer);
  if (ok && modes.includes('continuous')) {
    backTimer = setTimeout(() => apply(track, { focusMode: 'continuous' }), RETURN_TO_CONTINUOUS_MS);
  }
  return ok;
}
