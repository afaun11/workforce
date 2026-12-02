// Helper koordinat untuk pengaturan titik GPS gudang (peta / input manual).

/** Jarak haversine dalam meter (dibulatkan) — sama dengan backend attendance.js. */
export function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a = Math.sin(((lat2 - lat1) * Math.PI) / 360) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(((lon2 - lon1) * Math.PI) / 360) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/** "-6.26, 106.87" atau link Google Maps (@lat,lng / q=lat,lng / !3dlat!4dlng) -> { lat, lng } | null. */
export function parseCoordinates(text) {
  const s = decodeURIComponent(String(text || '')).trim();
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [new RegExp(`!3d${num}!4d${num}`), new RegExp(`@${num},\\s*${num}`), new RegExp(`[?&](?:q|query|ll|destination)=${num},\\s*${num}`), new RegExp(`^${num}\\s*[,; ]\\s*${num}$`)];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}
