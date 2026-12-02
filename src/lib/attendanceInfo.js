// Helper laporan presensi — port getAttendanceDurationInfo(), formatDisplayTimeWIB() & aturan "Late In" legacy.
const TZ = 'Asia/Jakarta';
export const MAX_SHIFT_MS = 18 * 60 * 60 * 1000;

export const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));

/** formatDisplayTimeWIB(): "07.57.44" (id-ID, WIB). */
export function fmtTimeWib(iso, withSeconds = true) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) }).replace(/:/g, '.');
}

/** Menit (WIB) jam masuk — legacy memakai getMinutes() jam perangkat (WIB). */
const wibMinute = (iso) => Number(new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, minute: '2-digit' }));
/** Late In = status 'late' atau menit masuk 1–30. */
export const isLateIn = (rec) => rec.checkInStatus === 'late' || (rec.checkInTime ? (() => { const m = wibMinute(rec.checkInTime); return m >= 1 && m <= 30; })() : false);

/** getAttendanceDurationInfo(): durasi kotor, efektif (potong 1 jam bila >= 5 jam), Miss Scan / Sedang Shift. */
export function durationInfo(rec, now = Date.now()) {
  if (!rec || !rec.checkInTime) return { durationMinutes: 0, durationStr: '-', effectiveMinutes: 0, effectiveHours: 0, statusOut: 'Belum Masuk', isMissScan: false, isOngoing: false };
  const validOut = !!rec.checkOutTime;
  const explicitMiss = !validOut && ((rec.notes || '').toLowerCase().includes('miss scan') || rec.checkInStatus === 'miss_scan');
  const inMs = new Date(rec.checkInTime).getTime();
  if (validOut && !explicitMiss) {
    let outMs = new Date(rec.checkOutTime).getTime();
    if (outMs < inMs && outMs + 864e5 - inMs <= 20 * 3600e3) outMs += 864e5;
    const grossMins = Math.max(0, Math.floor((outMs >= inMs ? outMs - inMs : 0) / 60000));
    const effMins = grossMins >= 300 ? Math.max(0, grossMins - 60) : grossMins;
    return { durationMinutes: grossMins, durationStr: `${Math.floor(grossMins / 60)} Jam ${grossMins % 60} Mnt`, effectiveMinutes: effMins, effectiveHours: Math.round((effMins / 60) * 10) / 10, statusOut: 'Sudah Pulang', isMissScan: false, isOngoing: false };
  }
  const elapsed = Math.max(0, now - inMs);
  if (explicitMiss || elapsed >= MAX_SHIFT_MS) {
    return { durationMinutes: 420, durationStr: '7 Jam (Miss Scan)', effectiveMinutes: 420, effectiveHours: 7, statusOut: 'Miss Scan', isMissScan: true, isOngoing: false };
  }
  const grossMins = Math.floor(elapsed / 60000);
  const effMins = grossMins >= 300 ? Math.max(0, grossMins - 60) : grossMins;
  return { durationMinutes: grossMins, durationStr: `Sedang Shift (${Math.floor(grossMins / 60)}j ${grossMins % 60}m)`, effectiveMinutes: effMins, effectiveHours: Math.round((effMins / 60) * 10) / 10, statusOut: 'Sedang Shift', isMissScan: false, isOngoing: true };
}

/** Lookup karyawan seperti legacy: nama (cleanStr) dulu, lalu NIK, lalu id. */
export function employeeLookup(employees) {
  const byName = new Map(); const byNik = new Map(); const byId = new Map();
  for (const u of employees) {
    if (u.name) byName.set(cleanStr(u.name), u);
    if (u.nik) byNik.set(u.nik.toUpperCase(), u);
    if (u.id) byId.set(u.id, u);
  }
  return (rec) => (rec.userName && byName.get(cleanStr(rec.userName))) || (rec.userNik && byNik.get(rec.userNik.toUpperCase())) || (rec.userId && byId.get(rec.userId)) || null;
}
