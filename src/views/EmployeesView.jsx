// Layar Data Karyawan — markup dari legacy/index.html (#view-employees, baris 1611-1717), baris tabel dari
// renderEmployeeTable(). Aksi: tambah/edit (modal), aktif/nonaktif, hapus satuan & massal, reset semua,
// upload Excel (gabung / ganti total), download Excel & template, "Bersihkan Ghost", buka ID Card.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCapability } from '../lib/capability.js';
import { AlertTriangle, CreditCard, Download, Edit3, FileSpreadsheet, Sparkles, Trash2, Upload, UserCheck, UserPlus, UserX } from 'lucide-react';
import { api } from '../lib/api.js';
import { downloadEmployeeTemplate, exportEmployeesExcel, isLikelyIdNotName, parseEmployeeWorkbook } from '../lib/employeeExcel.js';
import EmployeeFormModal from '../components/employees/EmployeeFormModal.jsx';

const TAB_ON = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white shadow-2xs transition inline-flex items-center gap-1.5';
const TAB_OFF = 'px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 transition inline-flex items-center gap-1.5';
const BADGE_ON = 'px-1.5 py-0.2 rounded-full text-[10px] bg-slate-700 text-slate-200 font-bold';
const BADGE_OFF = 'px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-700 font-bold';
const BTN = 'h-9 px-3.5 text-xs font-bold rounded-xl transition shadow-xs inline-flex items-center gap-1.5';

export default function EmployeesView({ session, onOpenIdCard }) {
  const warehouse = session.warehouse;
  const can = useCapability(session);
  const canAdd = can('perm_emp_add');
  const canEdit = can('perm_emp_edit');
  const canDelete = can('perm_emp_delete');
  const canIdCard = can('perm_idcard_single');
  const canUpload = can('perm_emp_upload_excel');
  const canDownload = can('perm_emp_download_excel');
  const canReset = session.user.role === 'admin' || session.permissions?.perm_emp_reset_all === true;

  const [employees, setEmployees] = useState(null);
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [modal, setModal] = useState(null); // { mode: 'add' | 'edit', employee }
  const fileRef = useRef(null);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/employees', { signal: ctrl.signal })
      .then((d) => setEmployees(d.employees))
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setEmployees((e) => e ?? []);
          window.alert(err.message);
        }
      });
    return () => ctrl.abort();
  }, [tick, warehouse]);

  const list = useMemo(() => employees ?? [], [employees]);
  const counts = useMemo(() => ({
    all: list.length,
    active: list.filter((u) => u.status !== 'inactive').length,
    inactive: list.filter((u) => u.status === 'inactive').length,
  }), [list]);
  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return list.filter((u) => {
      const act = u.status !== 'inactive';
      if (tab === 'active' && !act) return false;
      if (tab === 'inactive' && act) return false;
      return [u.name, u.dept, u.nik, u.email].some((v) => v && v.toLowerCase().includes(q));
    });
  }, [list, tab, query]);

  const toggleRow = (id, on) => setSelected((s) => {
    const n = new Set(s);
    if (on) n.add(id); else n.delete(id);
    return n;
  });
  const allChecked = filtered.length > 0 && filtered.every((u) => selected.has(u.id));
  const toggleAll = (on) => setSelected(() => (on ? new Set(filtered.map((u) => u.id)) : new Set()));
  const count = selected.size;

  const run = async (fn) => {
    try {
      await fn();
    } catch (err) {
      window.alert(`⚠ ${err.message}`);
    }
  };

  const toggleStatus = (u, status) => run(async () => {
    const on = status === 'active';
    const msg = `Apakah Anda yakin ingin ${on ? 'MENGAKTIFKAN KEMBALI' : 'MENONAKTIFKAN'} akun karyawan:\n\n• Nama: ${u.name}\n• NIK: ${u.nik}\n• Gudang: ${u.warehouse}\n\n${on ? 'Karyawan akan dapat melakukan scan presensi & login kembali.' : 'Karyawan tidak akan dapat scan presensi atau login, namun seluruh riwayat absensi masa lalu tetap tersimpan aman.'}`;
    if (!window.confirm(msg)) return;
    await api('/api/employees/status', { method: 'POST', body: { ids: [u.id], status } });
    reload();
    window.alert(`✅ Berhasil ${on ? 'mengaktifkan kembali' : 'menonaktifkan'} karyawan "${u.name}" (${u.nik}).`);
  });

  const bulkStatus = (status) => run(async () => {
    if (!count) return window.alert('Pilih minimal 1 karyawan dengan mencentang kotak di tabel.');
    const on = status === 'active';
    if (!window.confirm(`Apakah Anda yakin ingin ${on ? 'MENGAKTIFKAN KEMBALI' : 'MENONAKTIFKAN'} ${count} karyawan terpilih?`)) return undefined;
    const r = await api('/api/employees/status', { method: 'POST', body: { ids: [...selected], status } });
    setSelected(new Set());
    reload();
    window.alert(`✅ Berhasil ${on ? 'mengaktifkan kembali' : 'menonaktifkan'} ${r.changed} karyawan terpilih.`);
    return undefined;
  });

  const deleteOne = (u) => run(async () => {
    if (!window.confirm(`Hapus data karyawan "${u.name}" (${u.nik})?\nData akan dihapus permanen dari Gudang ${u.warehouse}.`)) return;
    await api('/api/employees/delete', { method: 'POST', body: { ids: [u.id] } });
    toggleRow(u.id, false);
    reload();
    window.alert(`✅ Karyawan "${u.name}" (${u.nik}) berhasil dihapus permanen dari sistem.`);
  });

  const deleteSelected = () => run(async () => {
    if (!count) return window.alert('Pilih minimal 1 karyawan dengan mencentang kotak di tabel.');
    if (!window.confirm(`⚠ PERINGATAN HAPUS MASAL:\nApakah Anda yakin ingin MENGHAPUS PERMANEN ${count} karyawan terpilih?\n\nData karyawan akan langsung dibersihkan permanen dari sistem.`)) return undefined;
    const r = await api('/api/employees/delete', { method: 'POST', body: { ids: [...selected] } });
    setSelected(new Set());
    reload();
    window.alert(`✅ Berhasil menghapus ${r.deleted} karyawan secara permanen dari sistem.`);
    return undefined;
  });

  const resetAll = () => run(async () => {
    if (!window.confirm(`⚠ PERINGATAN HAPUS TOTAL:\nApakah Anda yakin ingin MENGOSONGKAN SELURUH DATA KARYAWAN di Gudang ${warehouse}?\n\n(Akun Admin dan Akun Dedicated Scanner akan tetap dipertahankan untuk mengelola sistem).`)) return;
    await api('/api/employees/reset-all', { method: 'POST', body: {} });
    setSelected(new Set());
    reload();
    window.alert(`✅ Seluruh data karyawan di Gudang ${warehouse} telah berhasil dikosongkan secara permanen.\n\nAnda dapat langsung mengunggah file Excel baru.`);
  });

  // handleExcelUpload(): >= 10 baris = konfirmasi sinkron (ganti total); < 10 baris = OK gabung, Batal ganti total
  const onExcel = (e) => run(async () => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let parsed;
    try {
      parsed = await parseEmployeeWorkbook(file, warehouse);
    } catch (err) {
      window.alert(`Gagal membaca file Excel: ${err.message || err}`);
      return;
    }
    const { rows, targetWarehouse } = parsed;
    if (!rows.length) {
      window.alert('Tidak ada baris data karyawan yang ditemukan pada file Excel.');
      return;
    }
    let mode = 'replace';
    if (rows.length >= 10) {
      const ok = window.confirm(`📊 Ditemukan ${rows.length} data karyawan pada file Excel.\n\nSinkronkan data ini ke Gudang ${targetWarehouse}?\n\n• Karyawan yang cocok akan otomatis diperbarui datanya (nama, NIK/ID, departemen, dsb).\n• Karyawan baru dari Excel akan otomatis ditambahkan.\n• Total data karyawan aktif akan disinkronkan tepat berjumlah ${rows.length} orang (karyawan yang tidak ada di file DIHAPUS).\n• Riwayat absensi, lembur, dan izin tetap aman tersimpan.\n\nKlik [OK] untuk Memproses, atau [Cancel] untuk Batal.`);
      if (!ok) return;
    } else {
      mode = window.confirm(`📊 Ditemukan ${rows.length} data karyawan pada file Excel.\n\n• Klik [OK] untuk MENAMBAH / GABUNG ke daftar karyawan Gudang ${targetWarehouse} saat ini.\n• Klik [Cancel] untuk MENGGANTI TOTAL seluruh data karyawan dengan file ini saja.`) ? 'merge' : 'replace';
    }
    const r = await api('/api/employees/import', { method: 'POST', body: { warehouse: targetWarehouse, mode, rows } });
    setSelected(new Set());
    reload();
    window.alert(`✅ BERHASIL IMPORT & UPDATE DATA KARYAWAN DARI EXCEL!\n\n• Data Diperbarui (Updated): ${r.updated} orang\n• Data Ditambahkan (New): ${r.added} orang\n• Data Dihapus (tidak ada di file): ${r.removed} orang\n\nRiwayat absensi, cuti & lembur ikut diselaraskan bila NIK / nama berubah.`);
  });

  const purgeGhost = () => window.alert('ℹ Data Karyawan Bersih!\n\nNIK setiap karyawan dijaga unik oleh database, sehingga data duplikat / ghost tidak dapat terbentuk lagi.');

  const onSaved = (res, body) => {
    setModal(null);
    reload();
    if (res.employee && modal?.mode === 'add') {
      const e = res.employee;
      window.alert(res.hasAccount
        ? `✅ Karyawan ${e.name} (${e.nik}) berhasil ditambahkan dengan jabatan ${e.role.toUpperCase()}!\nAkun login sistem telah dibuat otomatis (Password: medika123, wajib diganti saat login pertama).`
        : `✅ Data karyawan ${e.name} (${e.nik}) berhasil ditambahkan dengan Departemen WAREHOUSE STAFF!\nKartu ID Card & Barcode siap digunakan untuk absensi.`);
    } else if (res.employee) {
      window.alert(`✅ Perubahan Data Berhasil Disimpan!\n\n• Nama: ${res.employee.name}\n• NIK: ${res.employee.nik}\n• Departemen (Bagian): ${String(res.employee.dept || body.dept).toUpperCase()}\n\nData karyawan telah otomatis diperbarui dan tersimpan permanen di sistem.`);
    }
  };

  const dim = count === 0 ? ' opacity-50 pointer-events-none' : '';
  return (
    <div id="view-employees" className="view-panel space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight">
            Data Karyawan Gudang <span id="emp-wh-title" className="text-slate-900 font-black">{warehouse}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Kelola data master karyawan presensi, cetak ID Card barcode, serta upload Excel</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canAdd && (
            <button type="button" id="btn-add-emp-modal" onClick={() => setModal({ mode: 'add' })} className={`${BTN} bg-slate-900 hover:bg-slate-800 text-white`}>
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" /><span>Tambah Karyawan</span>
            </button>
          )}
          {canUpload && (
            <label id="lbl-upload-excel" className={`cursor-pointer ${BTN} bg-white hover:bg-slate-50 text-slate-800 border border-slate-300`}>
              <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" /><span>Upload Excel</span>
              <input ref={fileRef} type="file" id="excel-file-input" accept=".xlsx, .xls, .csv" onChange={onExcel} className="sr-only" />
            </label>
          )}
          {canDownload && (
            <button type="button" id="btn-download-emp-excel" onClick={() => exportEmployeesExcel(list, warehouse)} className={`${BTN} bg-white hover:bg-slate-50 text-slate-800 border border-slate-300`} title="Download Seluruh Data Karyawan ke format Excel">
              <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" /><span>Download Excel</span>
            </button>
          )}
          {(canUpload || canAdd) && (
            <button type="button" id="btn-template-emp-excel" onClick={() => downloadEmployeeTemplate(warehouse)} className={`${BTN} bg-white hover:bg-slate-50 text-slate-700 border border-slate-300`} title="Download Template Format Upload Excel">
              <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" /><span>Template</span>
            </button>
          )}
          <button type="button" id="btn-deact-selected-emp" onClick={() => bulkStatus('inactive')} className={`${BTN} bg-slate-100 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 text-slate-700 border border-slate-300${dim}`} title="Nonaktifkan Karyawan Terpilih">
            <UserX className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" /><span>Nonaktifkan Terpilih</span>
          </button>
          <button type="button" id="btn-act-selected-emp" onClick={() => bulkStatus('active')} className={`${BTN} bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 text-slate-700 border border-slate-300${dim}`} title="Aktifkan Kembali Karyawan Terpilih">
            <UserCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /><span>Aktifkan Terpilih</span>
          </button>
          {canDelete && (
            <button type="button" id="btn-delete-selected-emp" onClick={deleteSelected} className={`${BTN} bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 text-slate-700 border border-slate-300${dim}`} title="Hapus Karyawan Terpilih Secara Permanen">
              <Trash2 className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" /><span>Hapus Terpilih (<span id="count-selected-emp-badge">{count}</span>)</span>
            </button>
          )}
          {(canDelete || canAdd) && (
            <button type="button" id="btn-purge-ghost-emp" onClick={purgeGhost} className={`${BTN} bg-white hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 text-slate-700 border border-slate-300`} title="Bersihkan Data Ghost / Akun Tak Dikenal & Duplikat">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /><span>Bersihkan Ghost</span>
            </button>
          )}
          {canReset && (
            <button type="button" id="btn-reset-all-emp" onClick={resetAll} className={`${BTN} bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 text-slate-700 border border-slate-300`} title="Kosongkan Seluruh Data Karyawan untuk Upload Excel Bersih (Khusus Admin)">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /><span>Reset Semua</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="relative flex-1 min-w-[240px]">
            <input type="text" id="emp-search-input" aria-label="Cari karyawan" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari Nama Karyawan, Departemen, atau NIK..." className="w-full px-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-slate-900 focus:outline-none" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs" role="tablist">
              {[['all', 'Semua', null], ['active', 'Aktif', 'bg-emerald-500'], ['inactive', 'Nonaktif', 'bg-rose-500']].map(([key, label, dot]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} id={`btn-emp-tab-${key}`} className={tab === key ? TAB_ON : TAB_OFF}>
                  {dot && <span className={`w-2 h-2 rounded-full ${dot}`} />}
                  <span>{label}</span>
                  <span id={`tab-count-${key}`} className={tab === key ? BADGE_ON : BADGE_OFF}>{counts[key]}</span>
                </button>
              ))}
            </div>
            <span id="emp-total-badge" className="text-xs font-bold px-3 py-1.5 bg-slate-100 text-slate-800 rounded-xl border border-slate-300">Total: {filtered.length} Karyawan ({warehouse})</span>
          </div>
        </div>

        <div className="overflow-x-auto custom-scroll border border-slate-200 rounded-2xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 text-slate-700 font-extrabold uppercase border-b border-slate-200">
              <tr>
                <th className="p-3.5 border-r border-slate-200 w-10 text-center">
                  {canDelete && <input type="checkbox" id="emp-master-check" aria-label="Pilih semua" checked={allChecked} onChange={(e) => toggleAll(e.target.checked)} className="w-4 h-4 rounded text-slate-900 focus:ring-slate-500 border-slate-300 cursor-pointer" />}
                </th>
                <th className="p-3.5 border-r border-slate-200 text-center w-12">No</th>
                <th className="p-3.5 border-r border-slate-200">Nama Karyawan</th>
                <th className="p-3.5 border-r border-slate-200">Departemen</th>
                <th className="p-3.5 border-r border-slate-200">Outsource</th>
                <th className="p-3.5 border-r border-slate-200">No Telpon</th>
                <th className="p-3.5 border-r border-slate-200">Email</th>
                <th className="p-3.5 border-r border-slate-200">JOIN DATE</th>
                <th className="p-3.5 border-r border-slate-200">Posisi</th>
                <th className="p-3.5 border-r border-slate-200 text-center">Status</th>
                <th className="p-3.5 text-right min-w-[220px]">Aksi</th>
              </tr>
            </thead>
            <tbody id="emp-table-body" className="divide-y divide-slate-100">
              {employees === null ? (
                <tr><td colSpan={11} className="p-6 text-center text-slate-400 font-medium">Memuat data karyawan...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={11} className="p-6 text-center text-slate-400 font-medium">Belum ada data karyawan {tab !== 'all' ? `berstatus ${tab === 'active' ? 'Aktif' : 'Nonaktif'}` : ''} di Gudang {warehouse}.</td></tr>
              ) : filtered.map((emp, idx) => {
                const role = (emp.role || 'staff').toLowerCase();
                const roleCls = role === 'supervisor' || role === 'admin' ? 'bg-slate-900 text-white' : role === 'coordinator' ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-700 border border-slate-200';
                const act = emp.status !== 'inactive';
                const hasAction = canEdit || canIdCard || canDelete;
                return (
                  <tr key={emp.id} className="hover:bg-slate-50 transition border-b border-slate-100">
                    <td className="p-3 border-r border-slate-100 text-center">
                      {canDelete
                        ? <input type="checkbox" name="emp-row-check" aria-label={`Pilih ${emp.name}`} checked={selected.has(emp.id)} onChange={(e) => toggleRow(emp.id, e.target.checked)} className="w-4 h-4 rounded text-slate-900 focus:ring-slate-900 border-slate-300 cursor-pointer" />
                        : <span className="text-slate-300 font-mono text-xs">-</span>}
                    </td>
                    <td className="p-3 border-r border-slate-100 font-mono text-slate-500 font-bold text-center">{idx + 1}</td>
                    <td className="p-3 border-r border-slate-100 font-bold text-slate-900">
                      {emp.name && !isLikelyIdNotName(emp.name) ? emp.name : `Karyawan (${emp.nik})`}<br /><span className="text-[10px] font-mono text-slate-400">NIK: {emp.nik}</span>
                    </td>
                    <td className="p-3 border-r border-slate-100 font-medium text-slate-700 uppercase font-mono text-[11px]">{emp.dept}</td>
                    <td className="p-3 border-r border-slate-100"><span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800">{emp.outsource || 'Internal'}</span></td>
                    <td className="p-3 border-r border-slate-100 font-mono text-slate-700">{emp.phone || '-'}</td>
                    <td className="p-3 border-r border-slate-100 font-mono text-[11px] text-slate-600">{emp.email || '-'}</td>
                    <td className="p-3 border-r border-slate-100 font-semibold text-slate-800">{emp.joinDate || '-'}</td>
                    <td className="p-3 border-r border-slate-100"><span className={`px-2.5 py-0.5 rounded text-[10px] font-bold ${roleCls}`}>{(emp.role || 'staff').toUpperCase()}</span></td>
                    <td className="p-3 border-r border-slate-100 text-center">
                      {act
                        ? <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-2xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Aktif</span>
                        : <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200/80 shadow-2xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-rose-500" />Nonaktif</span>}
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                        {canEdit && (
                          <button type="button" onClick={() => setModal({ mode: 'edit', employee: emp })} title="Edit Data Karyawan" className="h-7 px-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold transition shadow-2xs inline-flex items-center gap-1">
                            <Edit3 className="w-3 h-3 text-slate-500" aria-hidden="true" /><span>Edit</span>
                          </button>
                        )}
                        {canIdCard && (
                          <button type="button" onClick={() => onOpenIdCard(emp.nik)} title="Cetak ID Card Barcode" className="h-7 px-2 bg-white hover:bg-blue-50 text-blue-700 hover:border-blue-200 border border-slate-200 rounded-lg text-[11px] font-bold transition shadow-2xs inline-flex items-center gap-1">
                            <CreditCard className="w-3 h-3 text-blue-500" aria-hidden="true" /><span>ID Card</span>
                          </button>
                        )}
                        {canEdit && (act ? (
                          <button type="button" onClick={() => toggleStatus(emp, 'inactive')} title="Nonaktifkan Karyawan" className="h-7 px-2 bg-white hover:bg-amber-50 text-amber-700 hover:border-amber-300 border border-slate-200 rounded-lg text-[11px] font-bold transition shadow-2xs inline-flex items-center gap-1">
                            <UserX className="w-3 h-3 text-amber-600" aria-hidden="true" /><span>Nonaktifkan</span>
                          </button>
                        ) : (
                          <button type="button" onClick={() => toggleStatus(emp, 'active')} title="Aktifkan Kembali Karyawan" className="h-7 px-2 bg-white hover:bg-emerald-50 text-emerald-700 hover:border-emerald-300 border border-slate-200 rounded-lg text-[11px] font-bold transition shadow-2xs inline-flex items-center gap-1">
                            <UserCheck className="w-3 h-3 text-emerald-600" aria-hidden="true" /><span>Aktifkan</span>
                          </button>
                        ))}
                        {canDelete && (
                          <button type="button" onClick={() => deleteOne(emp)} title="Hapus Karyawan" aria-label={`Hapus ${emp.name}`} className="h-7 w-7 bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-200 rounded-lg transition shadow-2xs inline-flex items-center justify-center">
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {!hasAction && <span className="text-[11px] text-slate-400 font-medium italic">Lihat Saja</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <EmployeeFormModal
          mode={modal.mode}
          employee={modal.employee}
          warehouse={warehouse}
          canAssignAdmin={session.user.role === 'admin'}
          onClose={() => setModal(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}
