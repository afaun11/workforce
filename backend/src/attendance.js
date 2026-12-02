// =====================================================================================================
// attendance.js — presensi scan ID card. Port processAttendanceScan(), processScannedText(),
// processExternalBarcodeSubmit(), verifyGPSLocation(), getDistanceMeters(), renderScannerTodayRecords() dari
// legacy/index.html. Perbedaan yang disengaja:
//   - SEMUA aturan dijalankan di SERVER dengan jam server (WIB) — dulu di HP dengan jam HP (bisa salah/diubah).
//   - Satu karyawan dikunci per scan (pg_advisory_xact_lock) supaya dua pos scanner tidak mencatat ganda.
//   - Baris presensi = 1 per (gudang, NIK, tanggal) — sama dengan hasil dedup aplikasi lama.
// =====================================================================================================
import { getDb } from './config.js';
import { HttpError } from './http.js';
import { isAdmin, isManagementSystemAccount, isScanner } from './permissions.js';

export const MAX_ACTIVE_SHIFT_MS = 18 * 60 * 60 * 1000;
// Kode live 1 Des 2026: radius "Strict" — batas mutlak sesuai radius gudang (dulu +10 m).
export const GPS_TOLERANCE_M = 0;
// Kode live 1 Des 2026: absen pulang < 4 jam setelah masuk wajib dikonfirmasi (dulu: tolak bila < 1 menit).
export const EARLY_CHECKOUT_MIN_HOURS = 4;
const EARLY_CHECKOUT_MIN_MS = EARLY_CHECKOUT_MIN_HOURS * 60 * 60 * 1000;

const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));

// ---- Waktu WIB -----------------------------------------------------------------------------------------
export const wibDate = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
/** formatDisplayTimeWIB() + ' WIB', pemisah ':' (seperti yang ditampilkan aplikasi lama). */
export function wibTime(d, withSeconds = true) {
  const t = new Date(d).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Jakarta', hour12: false, hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}),
  });
  return `${t} WIB`;
}
const wibMinute = (d) => Number(new Date(d).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', minute: '2-digit' }));

// ---- GPS -----------------------------------------------------------------------------------------------
/** getDistanceMeters() — haversine, dibulatkan ke meter. */
export function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Apakah scan ini wajib lolos radius GPS (aturan aplikasi lama):
 *  - Kamera: akun Scanner pos & Admin = "mode cepat" tanpa GPS; scan kartu admin juga tanpa GPS.
 *  - PDA / Barcode Gun (kode live 1 Des 2026, "mode instan"): tanpa GPS untuk akun Scanner pos dan input dari
 *    alat scanner fisik; ketikan manual non-admin sudah ditolak lebih dulu, jadi praktis Gun = tanpa GPS.
 */
export function gpsRequired({ actor, method, code, hardware = false }) {
  const scannedAdmin = /^ADM|ADMIN/i.test(String(code ?? '').trim());
  if (isAdmin(actor) || scannedAdmin) return false;
  if (isScanner(actor)) return false;
  if (method === 'gun' && hardware) return false;
  return true;
}

/** Hasil cek GPS: { ok, distance, allowed, message }. gps = { lat, lng, accuracy } dari HP (atau null). */
export function checkGps(gps, wh) {
  const radius = Number(wh.radius_m) > 0 ? Number(wh.radius_m) : 100;
  const allowed = radius + GPS_TOLERANCE_M;
  if (!gps || !Number.isFinite(gps.lat) || !Number.isFinite(gps.lng)) {
    return { ok: false, distance: null, allowed, message: gps?.error || 'GPS lokasi HP wajib diaktifkan saat ingin absen!' };
  }
  if (!Number.isFinite(wh.lat) || !Number.isFinite(wh.lng)) {
    return { ok: false, distance: null, allowed, message: `Titik GPS Gudang ${wh.code} belum diatur. Hubungi Admin.` };
  }
  const distance = distanceMeters(gps.lat, gps.lng, wh.lat, wh.lng);
  if (distance <= allowed) return { ok: true, distance, allowed, message: null };
  return {
    ok: false,
    distance,
    allowed,
    message: `Gagal Absen: Posisi Anda berada di luar radius resmi Gudang ${wh.code}! Jarak Anda ke titik gudang: ${distance} meter (Batas toleransi maksimal: ${allowed} meter). Dekatkan HP ke area Gudang ${wh.code} untuk melakukan presensi.`,
  };
}

// ---- Pencocokan kartu (port processAttendanceScan bagian A-D + tahap 1-3) -------------------------------
export function resolveScannedUser(rawInput, primaryUsers, secondaryUsers) {
  const rawCode = String(rawInput ?? '').trim();
  let scannedNik = rawCode;
  let scannedName = '';

  if (rawCode.startsWith('{') && rawCode.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawCode);
      if (parsed.nik) scannedNik = String(parsed.nik);
      if (parsed.name) scannedName = String(parsed.name);
      if (parsed.id) scannedNik = String(parsed.id);
    } catch {
      // bukan JSON yang valid — perlakukan sebagai teks biasa
    }
  }
  if (scannedNik.includes('|')) {
    const parts = scannedNik.split('|').map((s) => s.trim());
    if (/(MBI|MAI|ADM|\d)/i.test(parts[0])) {
      scannedNik = parts[0];
      scannedName = parts[1] || '';
    } else {
      scannedName = parts[0];
      scannedNik = parts[1] || '';
    }
  }
  if (scannedNik.includes('?')) {
    try {
      const url = new URL(scannedNik, 'https://wfm.invalid/');
      const p = url.searchParams.get('nik') || url.searchParams.get('id') || url.searchParams.get('code');
      if (p) scannedNik = p;
    } catch {
      // bukan URL
    }
  }

  const cleanUpper = scannedNik.toUpperCase().trim();
  const cleanAlphaNum = cleanUpper.replace(/[^A-Z0-9]/g, '');
  const m = scannedNik.match(/(MBI|MAI)[-\s]?\d{2}[-\s]?\d{3,4}/i) || scannedNik.match(/ADM[-\s]?\d+/i) || scannedNik.match(/ADM-MAI/i) || scannedNik.match(/ABSEN-(MBI|MAI)/i);
  const extracted = m ? m[0].toUpperCase().replace(/\s+/g, '') : '';

  const exact = (u) => {
    const uNik = String(u.nik || '').toUpperCase().trim();
    const uBar = String(u.barcode_value || '').toUpperCase().trim();
    const uNikAn = uNik.replace(/[^A-Z0-9]/g, '');
    const uBarAn = uBar.replace(/[^A-Z0-9]/g, '');
    if (uNik && (uNik === cleanUpper || (cleanAlphaNum && uNikAn === cleanAlphaNum))) return true;
    if (uBar && (uBar === cleanUpper || (cleanAlphaNum && uBarAn === cleanAlphaNum))) return true;
    if (extracted && (uNik === extracted || uNikAn === extracted.replace(/[^A-Z0-9]/g, ''))) return true;
    return !!u.id && (u.id === scannedNik || u.id === rawCode);
  };
  const byName = (u) => {
    const cn = cleanStr(u.name);
    return !!cn && (cn === cleanStr(scannedNik) || (scannedName && cn === cleanStr(scannedName)) || cn === cleanStr(rawCode));
  };

  let user = primaryUsers.find(exact) || secondaryUsers.find(exact) || null;
  if (!user) user = primaryUsers.find(byName) || secondaryUsers.find(byName) || null;
  if (!user && cleanAlphaNum.length >= 6) {
    const cand = [...primaryUsers, ...secondaryUsers].filter((u) => u.nik && u.nik.toUpperCase().replace(/[^A-Z0-9]/g, '').endsWith(cleanAlphaNum));
    if (cand.length === 1) [user] = cand;
  }
  return user;
}

// ---- Status sesi ---------------------------------------------------------------------------------------
const hasOut = (r) => !!r.check_out_time;
const ms = (t) => (t ? new Date(t).getTime() : 0);

/** getAttendanceDurationInfo(): Miss Scan = ditandai, atau sesi tanpa pulang >= 18 jam. */
export function sessionState(r, now = Date.now()) {
  if (hasOut(r)) return 'done';
  const explicitMiss = /miss\s*scan/i.test(r.notes || '') || r.check_in_status === 'miss_scan';
  if (explicitMiss || (r.check_in_time && now - ms(r.check_in_time) >= MAX_ACTIVE_SHIFT_MS)) return 'miss_scan';
  return 'ongoing';
}

/** Baris presensi -> bentuk API (camelCase, seperti objek presensi aplikasi lama). */
export function publicAttendance(r, now = Date.now()) {
  return {
    id: r.id,
    warehouse: r.warehouse,
    userId: r.user_id,
    userNik: r.user_nik,
    userName: r.user_name,
    dept: r.dept,
    outsource: r.outsource,
    date: r.date,
    checkInTime: r.check_in_time ? new Date(r.check_in_time).toISOString() : null,
    checkOutTime: r.check_out_time ? new Date(r.check_out_time).toISOString() : null,
    checkInStatus: r.check_in_status,
    notes: r.notes,
    correctedByAdmin: r.corrected_by_admin,
    manualInput: r.manual_input,
    state: sessionState(r, now),
  };
}

export function stripMissScan(notes) {
  return String(notes || '')
    .replace(/\(?\s*miss\s*scan\s*\)?/gi, '')
    .replace(/\|\s*\|/g, '|')
    .replace(/^\s*[|-]+\s*|\s*[|-]+\s*$/g, '')
    .trim();
}

const result = (kind, fields) => ({ kind, ...fields });
/** Teks durasi konfirmasi pulang cepat: "35 detik" / "12 menit" / "2 jam 5 menit" (kode live). */
function shortDuration(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  if (h === 0 && m === 0) return `${Math.max(1, sec)} detik`;
  if (h === 0) return `${m} menit`;
  return m > 0 ? `${h} jam ${m} menit` : `${h} jam`;
}
const who = (u, warehouse) => ({ name: u.name, nik: u.nik || u.id, dept: u.dept || 'Staff', warehouse });

// ---- Proses scan ---------------------------------------------------------------------------------------
/**
 * @param {object} p
 * @param {object} p.actor     user sesi (dengan login overrides)
 * @param {string} p.warehouse gudang pos scanner (gudang aktif sesi)
 * @param {string} p.code      teks barcode / QR
 * @param {'check_in'|'check_out'} p.type
 * @param {'camera'|'gun'} p.method
 * @param {object|null} p.gps  { lat, lng, accuracy, error }
 * @param {boolean} p.hardware hasil deteksi alat scanner fisik (mode gun)
 * @param {boolean} [p.confirmEarly] petugas sudah menekan "Ya, Absen Pulang" pada konfirmasi pulang cepat
 * @param {Date} [p.now]
 */
export async function processScan({ actor, warehouse, code, type, method, gps, hardware, confirmEarly = false, now = new Date() }) {
  const db = getDb();
  const nowMs = now.getTime();
  const nowText = wibTime(now);
  const scannedAdmin = /^ADM|ADMIN/i.test(code);

  // Mode PDA: pengetikan manual ditolak (kecuali mode uji admin) — aplikasi lama processExternalBarcodeSubmit()
  if (method === 'gun' && !hardware && !isAdmin(actor) && !scannedAdmin) {
    return result('error', {
      title: 'Pengetikan Manual Ditolak!',
      subtitle: 'Sistem mendeteksi pengetikan manual. Dilarang mengetik NIK! Wajib memindai fisik kartu ID Card menggunakan alat scanner PDA / Barcode Gun.',
      name: 'Akses Ditolak', nik: code, dept: 'Pos Scanner', warehouse, time: nowText, statusText: 'Anti-Ketik Manual', voice: 'Pengetikan manual ditolak',
    });
  }

  const wh = await db('warehouses').where({ code: warehouse }).first();
  if (gpsRequired({ actor, method, code, hardware })) {
    const g = checkGps(gps, wh);
    if (!g.ok) {
      return result('error', {
        title: 'Di Luar Radius Gudang', subtitle: g.message, name: '-', nik: '-', dept: 'STAFF', warehouse, time: nowText,
        statusText: 'GPS Tidak Valid', voice: 'Di luar lokasi', gpsDistance: g.distance,
      });
    }
  }

  const otherWh = warehouse === 'MBI' ? 'MAI' : 'MBI';
  const users = await db('users').select('id', 'nik', 'name', 'warehouse', 'role', 'dept', 'outsource', 'status', 'barcode_value');
  const user = resolveScannedUser(code, users.filter((u) => u.warehouse === warehouse), users.filter((u) => u.warehouse === otherWh));

  if (!user) {
    return result('error', {
      title: 'Kartu Tidak Terdaftar', subtitle: `Barcode ID "${code}" tidak ditemukan di database karyawan.`,
      name: `ID: ${code}`, nik: '-', dept: '-', warehouse, time: nowText, statusText: 'Tidak Ditemukan', voice: 'Kartu tidak terdaftar',
    });
  }
  if (!isManagementSystemAccount(user) && user.status === 'inactive') {
    return result('error', {
      title: 'Kartu Berstatus Nonaktif', subtitle: `Karyawan "${user.name}" (${user.nik || user.id}) berstatus NONAKTIF. Hubungi Admin HRD.`,
      ...who(user, warehouse), time: nowText, statusText: 'Nonaktif', voice: 'Kartu karyawan berstatus nonaktif',
    });
  }
  if (!isManagementSystemAccount(user) && user.warehouse !== warehouse) {
    return result('error', {
      title: 'Beda Gudang Penempatan',
      subtitle: `Kartu presensi "${user.name}" (${user.nik || user.id}) terdaftar di Gudang ${user.warehouse}. Tidak dapat absen di Scanner Gudang ${warehouse}. Silakan absen di Pos Scanner Gudang ${user.warehouse}.`,
      ...who(user, user.warehouse), time: nowText, statusText: `Khusus Gudang ${user.warehouse}`, voice: 'Beda gudang penempatan',
    });
  }

  const nikKey = String(user.nik || user.id).toUpperCase();
  return db.transaction(async (trx) => {
    const lockKey = ['att', warehouse, nikKey].join(':');
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [lockKey]);
    const rows = await trx('attendance')
      .where({ warehouse })
      // user_nik selalu huruf besar (impor & scan menormalkan), jadi cukup pencocokan biasa
      .andWhere((q) => q.where({ user_nik: nikKey }).orWhere({ user_id: user.id }))
      .orderBy('check_in_time', 'desc')
      .limit(10);
    const open = rows.find((r) => !hasOut(r) && r.check_in_time && nowMs - ms(r.check_in_time) >= 0 && nowMs - ms(r.check_in_time) < MAX_ACTIVE_SHIFT_MS);
    const today = wibDate(now);

    if (type === 'check_in') {
      if (open) {
        const inText = wibTime(open.check_in_time);
        return result('warning', {
          title: 'Sudah Absen Masuk!',
          subtitle: `${user.name} (${user.nik || user.id}) sudah berhasil tercatat absen masuk pada jam ${inText} (Shift ${open.date}). Scan masuk tidak dapat diulang. Untuk absen pulang, silakan pilih tombol [Absen Keluar].`,
          ...who(user, warehouse), time: inText, statusText: 'Sudah Absen Masuk', voice: 'Sudah absen masuk',
        });
      }
      const doneToday = rows.find((r) => hasOut(r) && (r.date === today || wibDate(r.check_in_time) === today));
      if (doneToday) {
        const outText = wibTime(doneToday.check_out_time, false);
        return result('warning', {
          title: 'Shift Hari Ini Sudah Selesai!',
          subtitle: `${user.name} (${user.nik || user.id}) sudah selesai absen masuk (${doneToday.check_in_time ? wibTime(doneToday.check_in_time, false) : '-'}) dan pulang (${outText}) untuk hari ini. Presensi masuk tidak dapat diulang pada hari yang sama.`,
          ...who(user, warehouse), time: outText, statusText: 'Sudah Selesai Shift', voice: 'Shift hari ini sudah selesai',
        });
      }
      // Sesi lama tanpa pulang (> 18 jam) -> tandai Miss Scan (aplikasi lama: "FINALISASI SESI KEDALUWARSA")
      for (const r of rows.filter((x) => !hasOut(x) && !/miss\s*scan/i.test(x.notes || ''))) {
        await trx('attendance').where({ id: r.id }).update({
          notes: r.notes ? `${r.notes} (Miss Scan)` : 'Miss Scan',
          updated_at: now.toISOString(),
        });
      }
      const sameDay = rows.find((r) => r.date === today);
      if (sameDay) {
        // Aplikasi lama akan membuat baris ke-2 lalu menyatukannya (jam masuk awal tetap). 1 baris per hari di sini.
        return result('warning', {
          title: 'Presensi Hari Ini Sudah Tercatat',
          subtitle: `${user.name} (${user.nik || user.id}) sudah punya presensi masuk hari ini pukul ${wibTime(sameDay.check_in_time, false)} yang tidak ditutup lebih dari 18 jam (Miss Scan). Hubungi Admin untuk koreksi.`,
          ...who(user, warehouse), time: nowText, statusText: 'Miss Scan', voice: 'Presensi hari ini sudah tercatat',
        });
      }
      const isLate = (() => {
        const minute = wibMinute(now);
        return minute >= 1 && minute <= 30; // aturan aplikasi lama: menit ke-1 s.d. 30 setiap jam = terlambat
      })();
      const row = {
        id: `att-${warehouse.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        warehouse,
        user_id: user.id,
        user_nik: nikKey,
        user_name: user.name,
        dept: user.dept,
        outsource: user.outsource || 'Internal',
        date: today,
        check_in_time: now.toISOString(),
        check_out_time: null,
        check_in_status: isLate ? 'late' : 'on_time',
        notes: '',
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      };
      await trx('attendance').insert(row);
      return result('success', {
        type: 'check_in',
        title: 'Absen Masuk Berhasil!',
        subtitle: `Presensi ${user.name} (${user.outsource || 'Internal'}) sukses tercatat & tersinkron`,
        ...who(user, warehouse), time: nowText, statusText: isLate ? 'Terlambat' : 'Tepat Waktu', isLate,
        voice: String(user.name || '').split(' ')[0], record: publicAttendance(row, nowMs),
      });
    }

    // ---- check_out ----
    if (open) {
      const diff = Math.max(0, nowMs - ms(open.check_in_time));
      if (diff < EARLY_CHECKOUT_MIN_MS && !confirmEarly) {
        // showEarlyCheckoutConfirmModal(): HP menampilkan konfirmasi, lalu mengirim ulang dengan confirmEarly=true.
        return result('confirm', {
          title: 'Konfirmasi Absen Pulang Cepat',
          ...who(user, warehouse), time: wibTime(open.check_in_time), inTimeStr: wibTime(open.check_in_time),
          durationText: shortDuration(diff), minHours: EARLY_CHECKOUT_MIN_HOURS, shiftDate: open.date,
          statusText: 'Konfirmasi Pulang Cepat', voice: 'Konfirmasi pulang cepat',
        });
      }
      const patch = {
        check_out_time: now.toISOString(),
        user_nik: nikKey,
        user_name: user.name,
        user_id: user.id,
        dept: user.dept,
        outsource: user.outsource || open.outsource || 'Internal',
        notes: /miss\s*scan/i.test(open.notes || '') ? stripMissScan(open.notes) : open.notes,
        check_in_status: open.check_in_status === 'miss_scan' ? 'on_time' : open.check_in_status,
        updated_at: now.toISOString(),
      };
      await trx('attendance').where({ id: open.id }).update(patch);
      const hrs = Math.floor(diff / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      return result('success', {
        type: 'check_out',
        title: 'Absen Pulang Berhasil!',
        subtitle: `Presensi pulang ${user.name} sukses tercatat (Shift ${open.date}, durasi kerja ${hrs} jam ${mins} mnt)`,
        ...who(user, warehouse), time: nowText, statusText: 'Shift Selesai', isLate: false,
        voice: String(user.name || '').split(' ')[0], record: publicAttendance({ ...open, ...patch }, nowMs),
      });
    }
    const recent = rows[0];
    if (recent && hasOut(recent) && nowMs - ms(recent.check_out_time) < MAX_ACTIVE_SHIFT_MS) {
      const outText = wibTime(recent.check_out_time, false);
      return result('warning', {
        title: 'Sudah Absen Pulang!', subtitle: `${user.name} (${user.nik}) sudah tercatat absen pulang pada jam ${outText}.`,
        ...who(user, warehouse), time: outText, statusText: 'Sudah Pulang', voice: 'Sudah absen pulang',
      });
    }
    return result('error', {
      title: 'Belum Absen Masuk',
      subtitle: `${user.name} (${user.nik}) belum tercatat absen masuk untuk shift ini. Silakan pilih tombol [Absen Masuk] terlebih dahulu.`,
      ...who(user, warehouse), time: nowText, statusText: 'Belum Masuk', voice: 'Belum absen masuk',
    });
  });
}

// ---- Validasi input API --------------------------------------------------------------------------------
export function parseScanBody(body) {
  const b = body ?? {};
  const code = typeof b.code === 'string' ? b.code.trim() : '';
  if (!code) throw new HttpError(400, 'Kode barcode kosong');
  if (code.length > 300) throw new HttpError(400, 'Kode barcode terlalu panjang');
  if (!['check_in', 'check_out'].includes(b.type)) throw new HttpError(400, 'Jenis presensi tidak valid');
  if (!['camera', 'gun'].includes(b.method)) throw new HttpError(400, 'Metode pemindaian tidak valid');
  let gps = null;
  if (b.gps && typeof b.gps === 'object') {
    const lat = Number(b.gps.lat);
    const lng = Number(b.gps.lng);
    const ok = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    gps = ok
      ? { lat, lng, accuracy: Number.isFinite(Number(b.gps.accuracy)) ? Math.round(Number(b.gps.accuracy)) : null }
      : { error: typeof b.gps.error === 'string' ? b.gps.error.slice(0, 200) : null };
  }
  return { code, type: b.type, method: b.method, gps, hardware: b.hardware === true, confirmEarly: b.confirmEarly === true };
}

/** renderScannerTodayRecords(): masuk/pulang hari ini, atau sesi shift berjalan (< 18 jam). */
export async function todayRecords(warehouse, now = new Date()) {
  const today = wibDate(now);
  const since = new Date(now.getTime() - MAX_ACTIVE_SHIFT_MS).toISOString();
  const rows = await getDb()('attendance')
    .where({ warehouse })
    .andWhere((q) => q
      .where({ date: today })
      .orWhereRaw("(check_in_time AT TIME ZONE 'Asia/Jakarta')::date = ?::date", [today])
      .orWhereRaw("(check_out_time AT TIME ZONE 'Asia/Jakarta')::date = ?::date", [today])
      .orWhere((q2) => q2.whereNull('check_out_time').andWhere('check_in_time', '>=', since)))
    .orderBy('check_in_time', 'desc');
  return rows.map((r) => publicAttendance(r, now.getTime()));
}
