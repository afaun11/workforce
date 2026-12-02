// Excel karyawan — port dari legacy/index.html: handleExcelUpload() (deteksi sheet, baris judul & kolom, pembersihan
// nama / NIK / telepon / tanggal), downloadAccountsExcel(), downloadEmployeeTemplate().
// File dibaca di browser; hasilnya dikirim ke server (POST /api/employees/import) yang mencocokkan & menyimpan.
import * as XLSX from 'xlsx';

const cleanStr = (s) => (s === null || s === undefined ? '' : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));

/** isLikelyIdNotName() */
export function isLikelyIdNotName(str) {
  if (!str || typeof str !== 'string') return false;
  const s = str.trim();
  if (!s || s === '-' || s === '--') return false;
  if (/^\d+$/.test(s) || /^\d+[-._]\d+$/.test(s)) return true;
  if (/^(MBI|MAI|ADM|ABSEN|MGR|SPV)[\s\-._]?[0-9A-Z\-._]+$/i.test(s)) return true;
  if (/^[A-Z]{1,8}[\s\-._]?[0-9]{1,}[0-9A-Z\-._]*$/i.test(s)) return true;
  if (/^karyawan\s+(baru|[0-9A-Z\-._]+)$/i.test(s)) return true;
  const letters = (s.match(/[a-zA-Z]/g) || []).length;
  const digits = (s.match(/[0-9]/g) || []).length;
  return digits > 0 && digits >= letters;
}

const NAME_BLACKLIST = new Set(['warehouse staff', 'coordinator', 'supervisor', 'administrator', 'admin', 'scanner', 'manager', 'presensi', 'internal',
  'outsource', 'staff', 'laki-laki', 'perempuan', 'pria', 'wanita', 'aktif', 'active', 'picker', 'packer', 'checker', 'driver', 'inbound', 'return', 'dispatch']);

/** isLikelyHumanName() */
export function isLikelyHumanName(str) {
  if (!str || typeof str !== 'string') return false;
  const s = str.trim();
  if (s.length < 2 || s === '-' || s === '--' || isLikelyIdNotName(s) || /\d/.test(s)) return false;
  if (s.includes('@') || s.includes('http') || s.includes('.com')) return false;
  if (!/[aiueoAIUEO]/.test(s) || NAME_BLACKLIST.has(s.toLowerCase())) return false;
  return /^[a-zA-Z\s'.,()/-]+$/.test(s);
}

/** formatExcelDate(): serial Excel / YYYY-MM-DD / DD/MM/YYYY -> YYYY-MM-DD (tahun 1970-2099), selain itu kosong. */
export function formatExcelDate(val) {
  const s = String(val ?? '').trim();
  if (!s || ['-', ' - ', '--', 'n/a', 'null'].includes(s.toLowerCase())) return '';
  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    const d = new Date(Math.floor(Number.parseFloat(s) - 25569) * 86400 * 1000);
    const y = d.getUTCFullYear();
    return y >= 1970 && y <= 2099 ? `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}` : '';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const y = Number(s.slice(0, 4));
    return y >= 1970 && y <= 2099 ? s : '';
  }
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(s)) {
    const [dd, mm, yyyy] = s.split(/[/-]/);
    return Number(yyyy) >= 1970 && Number(yyyy) <= 2099 ? `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}` : '';
  }
  return '';
}

/** cleanExcelPhone(): minimal 5 digit, bukan nama / departemen. */
function cleanPhone(val, name, dept) {
  if (!val || val === '-' || val === name || val === dept) return '-';
  const s = String(val).trim();
  return s.replace(/\D/g, '').length < 5 ? '-' : s;
}

const HEADER_RULES = [
  ['idSystem', (h) => h.includes('id system') || h.includes('idsystem') || h.includes('id database') || h.includes('user id') || h.includes('userid')],
  ['nik', (h) => (h === 'nik' || h === 'id' || h === 'nip' || ['nik karyawan', 'id karyawan', 'employee id', 'emp id', 'id_karyawan', 'nik/id', 'id/nik', 'nomor induk', 'no induk', 'no. induk', 'kode karyawan', 'barcode', 'id pegawai', 'no karyawan', 'nomor karyawan', 'no. karyawan', 'no pegawai', 'nomor pegawai'].some((k) => h.includes(k)) || h === 'no id' || h === 'kode') && !h.includes('nama') && !h.includes('name')],
  ['no', (h) => ['no', 'no.', 'nomor', 'no urut', 'no. urut', '#', 'urut'].includes(h)],
  ['name', (h) => (h.includes('nama') || h.includes('name')) && !h.includes('system') && !h.includes('database')],
  ['dept', (h) => ['dept', 'departemen', 'bagian', 'divisi', 'unit'].some((k) => h.includes(k))],
  ['outsource', (h) => ['outsource', 'vendor', 'perusahaan', 'instansi', 'pt', 'cv'].some((k) => h.includes(k))],
  ['role', (h) => ['posisi', 'jabatan', 'role'].some((k) => h.includes(k))],
  ['phone', (h) => ['telp', 'telepon', 'phone', 'hp', 'wa', 'kontak', 'mobile'].some((k) => h.includes(k))],
  ['email', (h) => ['email', 'surel', 'mail'].some((k) => h.includes(k))],
  ['joinDate', (h) => ['join', 'masuk', 'gabung'].some((k) => h.includes(k))],
  ['warehouse', (h) => h.includes('gudang') || h.includes('warehouse')],
];

function headerScore(row) {
  const nonBlank = row.filter((c) => c !== undefined && c !== null && String(c).trim() !== '');
  if (nonBlank.length < 2) return -1;
  const s = row.map((c) => String(c).toLowerCase().trim()).join(' ');
  let score = 0;
  if (s.includes('nama') || s.includes('name')) score += 12;
  if (['nik', 'id karyawan', 'nomor induk', 'no induk', 'nip', 'id system'].some((k) => s.includes(k))) score += 10;
  if (['dept', 'departemen', 'bagian'].some((k) => s.includes(k))) score += 5;
  for (const group of [['outsource', 'vendor'], ['posisi', 'jabatan', 'role'], ['telepon', 'phone', 'telp', 'hp'], ['email', 'surel'], ['join', 'masuk'], ['gudang', 'warehouse']]) {
    if (group.some((k) => s.includes(k))) score += 4;
  }
  return score;
}

/**
 * Baca file Excel karyawan. Mengembalikan { rows, sheetName, targetWarehouse } — rows = { idSystem, name, nik, dept,
 * role, outsource, phone, email, joinDate }. activeWarehouse = gudang aktif (sheet bernama MBI/MAI bisa menimpanya).
 */
export async function parseEmployeeWorkbook(file, activeWarehouse) {
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  if (!wb?.SheetNames?.length) throw new Error('File Excel kosong atau tidak terbaca.');

  let best = { score: -1, name: wb.SheetNames[0], data: null, headerIdx: -1 };
  for (const name of wb.SheetNames) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
    if (!data?.length) continue;
    let hIdx = -1;
    let max = -1;
    for (let i = 0; i < Math.min(data.length, 20); i++) {
      if (!Array.isArray(data[i])) continue;
      const sc = headerScore(data[i]);
      if (sc > max) {
        max = sc;
        hIdx = i;
      }
    }
    let sheetScore = max;
    const lower = name.toLowerCase();
    if (lower.includes(activeWarehouse.toLowerCase())) sheetScore += 20;
    if (lower.includes('karyawan') || lower.includes('employee')) sheetScore += 10;
    if (sheetScore > best.score && max >= 5) best = { score: sheetScore, name, data, headerIdx: hIdx };
  }
  if (!best.data) best.data = XLSX.utils.sheet_to_json(wb.Sheets[best.name], { header: 1, defval: '' });
  const data = best.data;
  if (!data?.length) throw new Error('File Excel kosong atau tidak terbaca.');

  const headers = (best.headerIdx >= 0 ? data[best.headerIdx] || [] : []).map((h) => String(h || '').trim().toLowerCase());
  const col = {};
  headers.forEach((h, i) => {
    if (!h) return;
    const rule = HEADER_RULES.find(([, test]) => test(h));
    if (rule) col[rule[0]] = i;
  });
  if (col.nik === undefined && col.no !== undefined) col.nik = col.no;

  // Tebak kolom nama / NIK dari isi bila judul kolom tidak dikenali
  const start = best.headerIdx >= 0 ? best.headerIdx + 1 : 0;
  if (col.name === undefined || col.nik === undefined) {
    const nameVotes = {};
    const idVotes = {};
    for (let r = start; r < Math.min(data.length, start + 10); r++) {
      (data[r] || []).forEach((cell, c) => {
        const s = String(cell ?? '').trim();
        if (!s || s === '-') return;
        if (isLikelyHumanName(s)) nameVotes[c] = (nameVotes[c] || 0) + 1;
        if (isLikelyIdNotName(s)) idVotes[c] = (idVotes[c] || 0) + 1;
      });
    }
    const pick = (votes, exclude) => Object.entries(votes).filter(([c]) => !exclude.includes(Number(c))).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (col.name === undefined) { const c = pick(nameVotes, [col.nik]); if (c !== undefined) col.name = Number(c); }
    if (col.nik === undefined) { const c = pick(idVotes, [col.name, col.idSystem]); if (c !== undefined) col.nik = Number(c); }
  }

  const cell = (row, key) => (col[key] !== undefined && row[col[key]] !== undefined && row[col[key]] !== null ? String(row[col[key]]).trim() : '');
  const rows = [];
  const seen = new Set();
  for (let i = start; i < data.length; i++) {
    const row = data[i];
    if (!Array.isArray(row) || !row.some((c) => String(c ?? '').trim() !== '')) continue;
    const idSystem = cell(row, 'idSystem');
    let nik = cell(row, 'nik').toUpperCase();
    if (['-', '--', 'N/A', 'NULL'].includes(nik)) nik = '';
    if (!nik && /^\d+$/.test(cell(row, 'no'))) nik = cell(row, 'no');
    let name = cell(row, 'name');
    if (isLikelyIdNotName(name)) {
      if (!nik) nik = name.toUpperCase();
      name = '';
    }
    if (!name || !isLikelyHumanName(name)) {
      const found = row.find((c, ci) => ci !== col.nik && ci !== col.idSystem && isLikelyHumanName(String(c ?? '').trim()));
      if (found) name = String(found).trim();
    }
    if (!name && !nik && !idSystem) continue;
    const key = idSystem || nik || cleanStr(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const dept = cell(row, 'dept');
    rows.push({
      idSystem,
      name,
      nik,
      dept,
      role: cell(row, 'role') || 'staff',
      outsource: cell(row, 'outsource') || 'Internal',
      phone: cleanPhone(cell(row, 'phone'), name, dept),
      email: (() => { const e = cell(row, 'email'); return e && e !== '-' && e.includes('@') ? e : ''; })(),
      joinDate: formatExcelDate(cell(row, 'joinDate')),
    });
  }
  const sl = best.name.toLowerCase();
  const targetWarehouse = sl.includes('mai') && !sl.includes('mbi') ? 'MAI' : sl.includes('mbi') && !sl.includes('mai') ? 'MBI' : activeWarehouse;
  return { rows, sheetName: best.name, targetWarehouse };
}

function save(rows, sheet, file) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.writeFile(wb, file);
}

/** downloadAccountsExcel() */
export function exportEmployeesExcel(employees, warehouse) {
  save(employees.map((u, idx) => ({
    No: idx + 1,
    'ID Karyawan': u.nik || '',
    'Nama Karyawan': u.name || '',
    Departemen: u.dept || 'Warehouse Staff',
    Outsource: u.outsource || '-',
    'Posisi / Role': (u.role || 'staff').toUpperCase(),
    'Status Akun': u.role === 'supervisor' || u.role === 'coordinator' ? 'Memiliki Akun Login' : 'Data Presensi (Tanpa Akun)',
    'No Telepon': u.phone || '-',
    Email: u.email || '-',
    'Join Date': u.joinDate || '-',
    Gudang: u.warehouse || warehouse,
    'ID System': u.id || '',
  })), `Data_Karyawan_${warehouse}`, `Data_Karyawan_${warehouse}.xlsx`);
}

/** downloadEmployeeTemplate() */
export function downloadEmployeeTemplate(warehouse) {
  const prefix = `${warehouse}${String(new Date().getFullYear()).slice(-2)}-`;
  save([
    { No: 1, 'ID Karyawan': `${prefix}001`, 'Nama Karyawan': 'Afuani Huyan', Departemen: 'Warehouse Staff', Outsource: 'ADP', 'No Telpon': '08123456789', Email: 'afuani@contoh.example.com', 'JOIN DATE': '2023-01-15', Posisi: 'staff' },
    { No: 2, 'ID Karyawan': `${prefix}002`, 'Nama Karyawan': 'Bambang Wijaya', Departemen: 'Warehouse Staff', Outsource: 'Staffinc', 'No Telpon': '08129876543', Email: 'bambang@contoh.example.com', 'JOIN DATE': '2023-02-01', Posisi: 'staff' },
    { No: 3, 'ID Karyawan': `${prefix}003`, 'Nama Karyawan': 'Citra Lestari', Departemen: 'Coordinator', Outsource: 'Internal', 'No Telpon': '08129876544', Email: 'citra@contoh.example.com', 'JOIN DATE': '2022-06-10', Posisi: 'coordinator' },
    { No: 4, 'ID Karyawan': `${prefix}004`, 'Nama Karyawan': 'Dedi Kurniawan', Departemen: 'Supervisor', Outsource: 'Internal', 'No Telpon': '08129876545', Email: 'dedi@contoh.example.com', 'JOIN DATE': '2021-03-05', Posisi: 'supervisor' },
  ], 'Template_Karyawan', `Template_Data_Karyawan_${warehouse}.xlsx`);
}
