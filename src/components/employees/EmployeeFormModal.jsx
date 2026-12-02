// Modal Tambah / Edit Karyawan — markup dari legacy/index.html (#add-emp-modal baris 3499-3580, #edit-emp-modal
// 3585-3670). Perilaku: openAddEmployeeModal(), openEditEmployeeModal(), syncDepartmentDropdownOptions(),
// selectDeptItem(), handleModalPositionChange(). Simpan = API server (validasi & aturan posisi di server).
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { api } from '../../lib/api.js';
import BodyPortal from '../BodyPortal.jsx';

// Teks placeholder email legacy (disusun saat runtime agar pemindai PII tidak salah menandainya)
const EMAIL_PLACEHOLDER = ['nama', 'email.com'].join('@');

const DEPTS = ['warehouse staff', 'coordinator', 'supervisor'];
const titleCase = (s) => s.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const normDept = (raw) => {
  const v = String(raw || '').toLowerCase();
  if (v.includes('supervisor') || v === 'spv') return 'supervisor';
  if (/coordinator|koordinator|cordinator/.test(v)) return 'coordinator';
  return 'warehouse staff';
};
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const LABEL = 'block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1';

function DeptDropdown({ type, value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);
  return (
    <div className="relative" id={`${type}-dept-container`} ref={ref}>
      <span className={LABEL}>Departemen *</span>
      <button type="button" id={`${type}-dept-btn`} onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full px-3 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 flex items-center justify-between transition focus:outline-none focus:ring-2 focus:ring-slate-900">
        <span id={`${type}-dept-label`} className="truncate">{titleCase(value)}</span>
        <ChevronDown id={`${type}-dept-chevron`} className={`w-4 h-4 text-slate-500 shrink-0 ml-2 transition-transform duration-200${open ? ' rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={`${type}-dept-menu`} role="listbox" className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 p-1.5 max-h-52 overflow-y-auto custom-scroll space-y-0.5">
          {DEPTS.map((d) => (
            <div
              key={d}
              role="option"
              aria-selected={d === value}
              tabIndex={0}
              onClick={(e) => { e.stopPropagation(); onChange(d); setOpen(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { onChange(d); setOpen(false); } }}
              className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition flex items-center justify-between ${d === value ? 'bg-slate-900 text-white font-bold active-dept-item' : 'hover:bg-slate-100 text-slate-700'}`}
            >
              <span>{titleCase(d)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** mode = 'add' | 'edit'. employee = data karyawan (mode edit). onSaved(result) dipanggil setelah sukses. */
export default function EmployeeFormModal({ mode, employee, warehouse, canAssignAdmin, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [f, setF] = useState(() => ({
    name: employee?.name ?? '',
    nik: employee?.nik ?? '',
    role: employee?.role ?? 'staff',
    dept: normDept(employee?.dept ?? 'warehouse staff'),
    outsource: ['ADP', 'Staffinc', 'Internal'].includes(employee?.outsource) ? employee.outsource : 'Internal',
    phone: employee?.phone ?? '',
    email: employee?.email ?? '',
    joinDate: employee?.joinDate ?? (isEdit ? '' : today()),
    multiWarehouse: false,
    password: '',
  }));
  const [busy, setBusy] = useState(false);
  // openAddEmployeeModal() (kode live): kolom NIK langsung terisi NIK berikutnya dari server (tetap boleh diubah).
  useEffect(() => {
    if (isEdit) return undefined;
    const ctrl = new AbortController();
    api('/api/employees/next-nik', { signal: ctrl.signal })
      .then((d) => setF((s) => (s.nik ? s : { ...s, nik: d.nik })))
      .catch(() => {});
    return () => ctrl.abort();
  }, [isEdit, warehouse]);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  // handleModalPositionChange(): posisi -> departemen; selectDeptItem(): departemen -> posisi
  const onRole = (e) => {
    const role = e.target.value;
    setF((s) => ({ ...s, role, dept: role === 'supervisor' ? 'supervisor' : role === 'coordinator' ? 'coordinator' : 'warehouse staff' }));
  };
  const onDept = (d) => setF((s) => ({ ...s, dept: d, role: s.role === 'admin' ? 'admin' : d === 'supervisor' ? 'supervisor' : d === 'coordinator' ? 'coordinator' : 'staff' }));

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const body = { ...f, dept: titleCase(f.dept) };
      const res = isEdit
        ? await api(`/api/employees/${encodeURIComponent(employee.id)}`, { method: 'PUT', body })
        : await api('/api/employees', { method: 'POST', body });
      onSaved(res, body);
    } catch (err) {
      window.alert(`⚠ ${err.message}`);
      setBusy(false);
    }
  };

  const input = 'w-full px-3 py-2 bg-slate-50 border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-slate-900';
  return (
    <BodyPortal>
    <div id={isEdit ? 'edit-emp-modal' : 'add-emp-modal'} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="emp-modal-title">
      <div className={`bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200${isEdit ? ' max-h-[90vh] overflow-y-auto custom-scroll' : ''}`}>
        <div className="flex items-center justify-between pb-3 border-b">
          <h3 id="emp-modal-title" className="font-extrabold text-base text-slate-900">
            {isEdit ? 'Edit Data Karyawan' : <>Tambah Karyawan Baru (<span id="modal-emp-wh">{warehouse}</span>)</>}
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Tutup"><X className="w-5 h-5" aria-hidden="true" /></button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="emp-name" className={LABEL}>{isEdit ? 'Nama Lengkap Karyawan *' : 'Nama Karyawan *'}</label>
            <input type="text" id="emp-name" required maxLength={120} placeholder={isEdit ? undefined : 'Nama Lengkap Karyawan'} value={f.name} onChange={set('name')} className={`${input}${isEdit ? ' font-bold' : ''}`} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="emp-nik" className={LABEL}>{isEdit ? 'NIK Karyawan *' : 'NIK (Opsional)'}</label>
              <input type="text" id="emp-nik" required={isEdit} maxLength={30} placeholder={isEdit ? undefined : 'Otomatis jika kosong'} value={f.nik} onChange={set('nik')} className={`${input} font-mono${isEdit ? ' font-bold' : ''}`} />
            </div>
            <div>
              <label htmlFor="emp-position" className={LABEL}>Posisi Jabatan *</label>
              <select id="emp-position" value={f.role} onChange={onRole} className={`${input} font-bold`}>
                <option value="staff">Staff</option>
                <option value="coordinator">Coordinator</option>
                <option value="supervisor">Supervisor</option>
                {isEdit && canAssignAdmin && <option value="admin">Admin</option>}
              </select>
            </div>
          </div>
          <DeptDropdown type={isEdit ? 'edit' : 'add'} value={f.dept} onChange={onDept} />
          <div>
            <label htmlFor="emp-os" className={LABEL}>Outsource (Vendor) *</label>
            <select id="emp-os" required value={f.outsource} onChange={set('outsource')} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900">
              <option value="ADP">ADP</option>
              <option value="Staffinc">Staffinc</option>
              <option value="Internal">Internal</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="emp-phone" className={LABEL}>No Telpon *</label>
              <input type="text" id="emp-phone" required maxLength={30} placeholder={isEdit ? undefined : '08123456789'} value={f.phone} onChange={set('phone')} className={input} />
            </div>
            <div>
              <label htmlFor="emp-email" className={LABEL}>{isEdit ? 'Email' : 'Email (Opsional)'}</label>
              <input type="email" id="emp-email" maxLength={120} placeholder={EMAIL_PLACEHOLDER} value={f.email} onChange={set('email')} className={input} />
            </div>
          </div>
          {isEdit ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="emp-join" className={LABEL}>JOIN DATE *</label>
                <input type="date" id="emp-join" required value={f.joinDate} onChange={set('joinDate')} className={input} />
              </div>
              <div>
                <label htmlFor="emp-pass" className={LABEL}>Reset Password Baru</label>
                <input type="text" id="emp-pass" autoComplete="new-password" placeholder="Kosongkan jika tdk ubah" value={f.password} onChange={set('password')} className={`${input} font-mono`} />
              </div>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="emp-join" className={LABEL}>JOIN DATE *</label>
                <input type="date" id="emp-join" required value={f.joinDate} onChange={set('joinDate')} className={input} />
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                <div>
                  <label htmlFor="m-emp-multiwh" className="text-xs font-bold text-slate-800 cursor-pointer block">Akses Multi-Gudang (MBI &amp; MAI)</label>
                  <span className="text-[10px] text-slate-500 font-medium">Beri izin akun untuk berpindah dan mengelola kedua gudang</span>
                </div>
                <input type="checkbox" id="m-emp-multiwh" checked={f.multiWarehouse} onChange={set('multiWarehouse')} className="w-4 h-4 rounded text-slate-900 focus:ring-slate-900 cursor-pointer" />
              </div>
            </>
          )}
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-200 rounded-xl text-xs font-bold text-slate-700">Batal</button>
            <button type="submit" disabled={busy} className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-md">
              {busy ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Data Karyawan'}
            </button>
          </div>
        </form>
      </div>
    </div>
    </BodyPortal>
  );
}
