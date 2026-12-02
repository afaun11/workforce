// =====================================================================================================
// import-legacy.js — isi PostgreSQL dari hasil export-legacy.js (data aplikasi lama). Satu transaksi:
// gagal = tidak ada yang berubah.
//
// Pakai (dari folder backend/):
//   node scripts/import-legacy.js "<folder legacy-export-...>"            # tabel harus kosong
//   node scripts/import-legacy.js "<folder>" --replace                    # hapus data lama di PostgreSQL dulu
//   node scripts/import-legacy.js "<folder>" --dry-run                    # hitung & laporan saja, tanpa menyimpan
//   tambahan: --include-firestore-only-requests  (ikut impor cuti/lembur yang HANYA ada di Firestore)
//
// Aturan sumber (lihat STATUS_MIGRASI_DAN_GO_LIVE.md "Impor data lama"):
//   - Karyawan, cuti, lembur: Supabase (sumber resmi aplikasi lama). Duplikat NIK disatukan (updated_at terbaru).
//   - Presensi: Supabase + Firestore + Realtime DB (yang ID-nya belum ada di Supabase), lalu dinormalisasi persis
//     seperti aplikasi lama (scripts/legacy/normalize.js) -> 1 baris per karyawan per hari.
//   - Titik GPS gudang: sumber dengan waktu ubah terbaru (Firestore gps_config / master_snapshot / Realtime DB).
//   - Password di-hash bcrypt; password bawaan/kosong -> wajib ganti saat login pertama.
// Laporan JSON (tanpa password) ditulis ke folder export yang sama.
// =====================================================================================================
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getDb, closeDb } from '../src/config.js';
import { isAdmin, isAllowedToLogin } from '../src/permissions.js';
import {
  normalizeAttendance, attendanceFromSupabase, attendanceRow, userFromSupabase, leaveFromSupabase, overtimeFromSupabase,
} from './legacy/normalize.js';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const REPLACE = args.includes('--replace');
const DRY = args.includes('--dry-run');
const INCLUDE_FS_REQUESTS = args.includes('--include-firestore-only-requests');
if (!dir || !fs.existsSync(path.join(dir, 'manifest.json'))) {
  console.error('Pakai: node scripts/import-legacy.js "<folder legacy-export-...>" [--replace] [--dry-run]');
  process.exit(1);
}

const load = (f, fallback = null) => {
  const p = path.join(dir, f);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback;
};
const asArray = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const lower = (arr) => new Set(asArray(arr).filter(Boolean).map((x) => String(x).trim().toLowerCase()));
const WH = ['MBI', 'MAI'];
const report = { export_dir: path.resolve(dir), imported_at: new Date().toISOString(), dry_run: DRY, warnings: [] };

// ---- Muat sumber ---------------------------------------------------------------------------------------
const manifest = load('manifest.json');
const sb = {
  users: load('supabase.wfm_users.json', []),
  attendance: load('supabase.wfm_attendance.json', []),
  leaves: load('supabase.wfm_leaves.json', []),
  overtime: load('supabase.wfm_overtime.json', []),
};
const fsx = Object.fromEntries(WH.map((w) => [w, {
  meta: load(`firestore.${w}._metadata.json`, []),
  attendance: load(`firestore.${w}.attendance.json`, []),
  leaves: load(`firestore.${w}.leaves.json`, []),
  overtime: load(`firestore.${w}.overtime.json`, []),
  system: load(`firestore.${w}.meta.json`, []),
}]));
const rtdb = Object.fromEntries(WH.map((w) => [w, load(`rtdb.${w}.wfm_database.json`, null)]));
const metaDoc = (w, id) => fsx[w].meta.find((d) => d._docId === id) || null;

// Tombstone (data yang sudah dihapus di aplikasi lama) & registri NIK nonaktif
const deleted = Object.fromEntries(WH.map((w) => {
  const snap = metaDoc(w, 'master_snapshot') || {};
  const rt = rtdb[w] || {};
  return [w, {
    attendance: new Set([...lower(snap.deleted_attendance_ids), ...lower(rt.deleted_attendance_ids)]),
    leaves: lower(snap.deleted_leave_ids),
    overtime: lower(snap.deleted_overtime_ids),
    users: new Set([...lower(snap.deleted_user_keys), ...lower(rt.deleted_user_keys)]),
  }];
}));
const inactiveNiks = new Set(WH.flatMap((w) => asArray(metaDoc(w, 'inactive_registry')?.niks).map((n) => String(n).toUpperCase().trim())));

// ---- Karyawan ------------------------------------------------------------------------------------------
const userByNik = new Map();
const userDupes = [];
for (const r of sb.users) {
  if (!WH.includes(r.warehouse)) {
    report.warnings.push(`user ${r.id}: gudang tidak dikenal "${r.warehouse}" — dilewati`);
    continue;
  }
  const keyNik = String(r.nik || '').toUpperCase().trim();
  if (!keyNik) {
    report.warnings.push(`user ${r.id}: NIK kosong — dilewati`);
    continue;
  }
  const delKeys = deleted[r.warehouse].users;
  if (delKeys.has(String(r.id).toLowerCase()) || delKeys.has(keyNik.toLowerCase())) continue;
  const prev = userByNik.get(keyNik);
  if (prev) {
    const keepNew = String(r.updated_at || '') > String(prev.updated_at || '');
    userDupes.push({ nik: keyNik, kept: keepNew ? r.id : prev.id, dropped: keepNew ? prev.id : r.id });
    if (!keepNew) continue;
  }
  userByNik.set(keyNik, r);
}
const userEntries = [...userByNik.values()].map((r) => userFromSupabase(r, { inactiveNiks, isAllowedToLogin, isAdmin }));
const users = userEntries.map((e) => e.row);
report.users = {
  supabase_rows: sb.users.length,
  imported: users.length,
  duplicates_merged: userDupes,
  inactive: users.filter((u) => u.status === 'inactive').map((u) => u.nik),
  with_password: userEntries.filter((e) => e.passwordPlan.plain).length,
  must_change_password: userEntries.filter((e) => e.passwordPlan.mustChange).map((e) => e.row.nik),
};

// ---- Presensi ------------------------------------------------------------------------------------------
const attendanceRows = [];
report.attendance = {};
const sbAttIds = new Set(sb.attendance.map((r) => r.id));
for (const w of WH) {
  const fromSb = sb.attendance.filter((r) => r.warehouse === w).map(attendanceFromSupabase);
  const fromFs = fsx[w].attendance
    .filter((d) => !sbAttIds.has(d.id || d._docId))
    .map((d) => ({ ...d, id: d.id || d._docId, warehouse: w, _source: 'firestore' }));
  const fromRt = asArray(rtdb[w]?.[`${w.toLowerCase()}_attendance`])
    .filter((d) => d && d.id && !sbAttIds.has(d.id))
    .map((d) => ({ ...d, warehouse: w, _source: 'rtdb' }));
  const whUsers = users.filter((u) => u.warehouse === w).map((u) => ({ id: u.id, nik: u.nik, name: u.name, dept: u.dept, outsource: u.outsource }));
  const { records, stats } = normalizeAttendance([...fromSb, ...fromFs, ...fromRt], { users: whUsers, deletedIds: deleted[w].attendance });
  const seenDay = new Set();
  let skipped = 0;
  for (const a of records) {
    const row = attendanceRow(a, w);
    const dayKey = `${row.user_nik}|${row.date}`;
    if (!row.date || !row.user_nik || seenDay.has(dayKey)) {
      skipped++;
      report.warnings.push(`presensi ${row.id} (${row.user_nik || '?'} ${row.date || '?'}): tanpa NIK/tanggal atau bentrok — dilewati`);
      continue;
    }
    seenDay.add(dayKey);
    attendanceRows.push(row);
  }
  report.attendance[w] = { supabase: fromSb.length, firestore_only: fromFs.length, rtdb_only: fromRt.length, ...stats, skipped, imported: stats.output - skipped };
}

// ---- Cuti & lembur -------------------------------------------------------------------------------------
function requests(kind, mapper) {
  const sbRows = sb[kind];
  const ids = new Set(sbRows.map((r) => r.id));
  const rows = sbRows.filter((r) => !deleted[r.warehouse]?.[kind].has(String(r.id).toLowerCase())).map(mapper);
  const fsOnly = WH.flatMap((w) => fsx[w][kind]
    .filter((d) => !ids.has(d.id || d._docId) && !deleted[w][kind].has(String(d.id || d._docId).toLowerCase()))
    .map((d) => ({ ...d, id: d.id || d._docId, warehouse: w })));
  const listed = fsOnly.map((d) => ({ id: d.id, warehouse: d.warehouse, nik: d.userNik, date: d.date || d.startDate, status: d.status, updated: d._updateTime }));
  if (INCLUDE_FS_REQUESTS) {
    for (const d of fsOnly) {
      const { id, warehouse, ...raw } = d;
      rows.push(mapper({ id, warehouse, raw_data: raw, user_nik: raw.userNik, user_name: raw.userName, status: raw.status, updated_at: raw.updatedAt || raw._updateTime }));
    }
  }
  const valid = rows.filter((r) => (kind === 'leaves' ? r.start_date : r.date) && r.user_nik && WH.includes(r.warehouse));
  if (valid.length !== rows.length) report.warnings.push(`${kind}: ${rows.length - valid.length} baris tanpa tanggal/NIK — dilewati`);
  report[kind] = { supabase: sbRows.length, firestore_only: listed, firestore_only_imported: INCLUDE_FS_REQUESTS, imported: valid.length };
  return valid;
}
const leaveRows = requests('leaves', leaveFromSupabase);
const overtimeRows = requests('overtime', overtimeFromSupabase);

// ---- Titik GPS gudang ----------------------------------------------------------------------------------
const warehouseRows = [];
report.gps = {};
for (const w of WH) {
  const cands = [];
  const push = (source, c, ts) => {
    if (c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng))) {
      cands.push({ source, lat: Number(c.lat), lng: Number(c.lng), radius: Number(c.radius) || null, ts: ts || '' });
    }
  };
  const gps = metaDoc(w, 'gps_config');
  push('firestore _metadata/gps_config', gps, gps?.updatedAt);
  const snap = metaDoc(w, 'master_snapshot');
  push('firestore _metadata/master_snapshot.coords', snap?.coords, snap?.updatedAt);
  const sys = fsx[w].system.find((d) => d._docId === 'system_state');
  push('firestore meta/system_state.coords', sys?.coords, sys?.lastMigratedAt);
  const rt = rtdb[w];
  if (rt) push('realtime db coords', { ...rt[`${w.toLowerCase()}_coords`], radius: rt[`${w.toLowerCase()}_coords`]?.radius ?? rt.gps_radius }, rt.updatedAt);
  cands.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  const pick = cands[0];
  report.gps[w] = { chosen: pick || null, candidates: cands };
  if (new Set(cands.map((c) => `${c.lat},${c.lng},${c.radius}`)).size > 1) {
    report.warnings.push(`GPS ${w}: sumber berbeda-beda — dipakai yang terbaru (${pick.source}, radius ${pick.radius} m). Cek di menu Pengaturan.`);
  }
  if (pick) warehouseRows.push({ code: w, lat: pick.lat, lng: pick.lng, radius_m: pick.radius || 30, updated_by: 'impor data lama', updated_at: pick.ts || new Date().toISOString() });
}

// ---- Simpan --------------------------------------------------------------------------------------------
async function main() {
  console.log(`Sumber: ${path.resolve(dir)} (diekspor ${manifest.exported_at})`);
  console.log(`Karyawan ${users.length} | Presensi ${attendanceRows.length} | Cuti ${leaveRows.length} | Lembur ${overtimeRows.length}`);
  for (const w of WH) console.log(`  presensi ${w}:`, JSON.stringify(report.attendance[w]));

  if (!DRY) {
    console.log('Meng-hash kata sandi (bcrypt)...');
    for (const e of userEntries) {
      e.row.password_hash = e.passwordPlan.plain ? await bcrypt.hash(e.passwordPlan.plain, 10) : null;
      e.row.must_change_password = e.passwordPlan.mustChange;
    }
    const db = getDb();
    await db.transaction(async (trx) => {
      const [{ n }] = (await trx.raw('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM attendance) + (SELECT count(*) FROM leaves) + (SELECT count(*) FROM overtime) AS n')).rows;
      if (Number(n) > 0 && !REPLACE) throw new Error('Database sudah berisi data. Ulangi dengan --replace untuk menimpa.');
      if (REPLACE) {
        for (const t of ['sessions', 'attendance', 'leaves', 'overtime', 'users']) await trx(t).del();
      }
      const json = (rows, cols) => rows.map((r) => ({ ...r, ...Object.fromEntries(cols.map((c) => [c, r[c] === null ? null : JSON.stringify(r[c])])) }));
      await db.batchInsert('users', json(users, ['permissions', 'legacy_extra']), 200).transacting(trx);
      await db.batchInsert('attendance', json(attendanceRows, ['legacy_extra']), 500).transacting(trx);
      await db.batchInsert('leaves', json(leaveRows, ['legacy_extra']), 200).transacting(trx);
      await db.batchInsert('overtime', json(overtimeRows, ['legacy_extra']), 200).transacting(trx);
      for (const wr of warehouseRows) {
        const { code, ...rest } = wr;
        await trx('warehouses').where({ code }).update(rest);
      }
      const counts = {};
      for (const t of ['users', 'attendance', 'leaves', 'overtime']) counts[t] = Number((await trx(t).count({ c: '*' }))[0].c);
      const expected = { users: users.length, attendance: attendanceRows.length, leaves: leaveRows.length, overtime: overtimeRows.length };
      for (const t of Object.keys(expected)) {
        if (counts[t] !== expected[t]) throw new Error(`Jumlah ${t} tidak cocok: DB ${counts[t]} vs data ${expected[t]}`);
      }
      report.db_counts = counts;
      await trx('app_settings')
        .insert({ key: 'legacy_import', value: JSON.stringify({ exported_at: manifest.exported_at, imported_at: report.imported_at, counts }), updated_by: 'import-legacy' })
        .onConflict('key')
        .merge();
    });
    console.log('Tersimpan. Jumlah di database:', JSON.stringify(report.db_counts));
  }

  const out = path.join(dir, `import-report${DRY ? '-dry' : ''}.json`);
  fs.writeFileSync(out, JSON.stringify(report, null, 1));
  console.log(`Peringatan: ${report.warnings.length}. Laporan: ${out}`);
  for (const w of report.warnings.slice(0, 15)) console.log('  -', w);
}

main()
  .catch((err) => {
    console.error('GAGAL (tidak ada data yang berubah):', err.message);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
