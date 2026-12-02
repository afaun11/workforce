// =====================================================================================================
// export-legacy.js — salin SEMUA data aplikasi lama (legacy/index.html) ke file JSON lokal. HANYA MEMBACA (GET).
//
// Sumber yang dibaca (sama dengan yang dipakai aplikasi lama):
//   1. Supabase REST      : wfm_users, wfm_attendance, wfm_leaves, wfm_overtime (semua baris, per 1000)
//   2. Firestore (2 proyek: MBI & MAI): _metadata, users, attendance, leaves, overtime, meta
//   3. Firebase Realtime DB (2 proyek): wfm_database.json (bila tidak dikunci), wfm_audio.json (suara kustom)
//
// Alamat & kunci TIDAK ditulis di kode (lihat legacy/index.html untuk nilainya) — isi lewat environment:
//   LEGACY_SUPABASE_URL=https://<proyek>.supabase.co  LEGACY_SUPABASE_KEY=<anon/publishable key>
//   LEGACY_FIREBASE_MBI=<project id Firebase MBI>     LEGACY_FIREBASE_MAI=<project id Firebase MAI>
//
// Pakai:  node scripts/export-legacy.js "<folder tujuan DI LUAR proyek>"
// Hasil:  <folder>/legacy-export-<YYYYMMDD-HHMM>/*.json + manifest.json (jumlah per sumber).
// File hasil berisi data karyawan & password lama — JANGAN simpan di folder proyek.
// =====================================================================================================
import fs from 'node:fs';
import path from 'node:path';

const need = (k) => {
  const v = process.env[k];
  if (!v) {
    console.error(`Variabel ${k} wajib diisi (lihat komentar di atas skrip).`);
    process.exit(1);
  }
  return v;
};

const outRoot = process.argv[2];
if (!outRoot) {
  console.error('Pakai: node scripts/export-legacy.js "<folder tujuan di luar proyek>"');
  process.exit(1);
}
const projectRoot = path.resolve(import.meta.dirname, '..', '..');
const rel = path.relative(projectRoot.toLowerCase(), path.resolve(outRoot).toLowerCase());
if (!rel || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
  console.error('Folder tujuan tidak boleh di dalam proyek (data berisi password & data pribadi).');
  process.exit(1);
}

const SUPABASE_URL = need('LEGACY_SUPABASE_URL').replace(/\/$/, '');
const SUPABASE_KEY = need('LEGACY_SUPABASE_KEY');
const FIREBASE = { MBI: need('LEGACY_FIREBASE_MBI'), MAI: need('LEGACY_FIREBASE_MAI') };
for (const u of [SUPABASE_URL]) if (!u.startsWith('https://')) throw new Error('LEGACY_SUPABASE_URL harus https://');

const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }).replace(/[-:]/g, '').replace(' ', '-').slice(0, 13);
const outDir = path.join(path.resolve(outRoot), `legacy-export-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });
const manifest = { exported_at: new Date().toISOString(), sources: {} };

const save = (name, data, count) => {
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 1));
  manifest.sources[name] = count;
  console.log(`  ${name.padEnd(42)} ${count}`);
};

async function getJson(url, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers, cache: 'no-store' });
    if (res.ok) return res.json();
    if (attempt >= 3 || (res.status !== 429 && res.status < 500)) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
}

// ---- 1. Supabase -------------------------------------------------------------------------------------
async function exportSupabase() {
  console.log('Supabase:');
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  for (const table of ['wfm_users', 'wfm_attendance', 'wfm_leaves', 'wfm_overtime']) {
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const batch = await getJson(`${SUPABASE_URL}/rest/v1/${table}?select=*&order=id.asc`, {
        ...headers,
        Range: `${offset}-${offset + 999}`,
      });
      all.push(...batch);
      if (batch.length < 1000) break;
    }
    save(`supabase.${table}.json`, all, all.length);
  }
}

// ---- 2. Firestore ------------------------------------------------------------------------------------
function fromValue(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromValue(x)]));
  return null;
}
const fromDoc = (d) => ({
  _docId: decodeURIComponent(d.name.split('/').pop()),
  _updateTime: d.updateTime,
  ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromValue(v)])),
});

async function exportFirestore() {
  for (const [wh, project] of Object.entries(FIREBASE)) {
    console.log(`Firestore ${wh}:`);
    for (const col of ['_metadata', 'users', 'attendance', 'leaves', 'overtime', 'meta']) {
      const all = [];
      let token = '';
      do {
        const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${col}?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
        const json = await getJson(url);
        all.push(...(json.documents || []).map(fromDoc));
        token = json.nextPageToken || '';
      } while (token);
      save(`firestore.${wh}.${col}.json`, all, all.length);
    }
  }
}

// ---- 3. Realtime Database ----------------------------------------------------------------------------
async function exportRtdb() {
  for (const [wh, project] of Object.entries(FIREBASE)) {
    console.log(`Realtime DB ${wh}:`);
    for (const node of ['wfm_database', 'wfm_audio']) {
      try {
        const data = await getJson(`https://${project}-default-rtdb.firebaseio.com/${node}.json`);
        save(`rtdb.${wh}.${node}.json`, data, data ? Object.keys(data).length : 0);
      } catch (err) {
        manifest.sources[`rtdb.${wh}.${node}.json`] = `tidak terbaca (${err.message})`;
        console.log(`  rtdb.${wh}.${node}.json`.padEnd(44), `tidak terbaca (${err.message})`);
      }
    }
  }
}

await exportSupabase();
await exportFirestore();
await exportRtdb();
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`\nSelesai: ${outDir}`);
