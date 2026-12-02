// Layar Laporan & Rekapitulasi — markup dari legacy/index.html (#view-reports-group, baris 2034-2068);
// tab & izin = switchReportTab() + applyRolePermissions() bagian 4.6.
import { useState } from 'react';
import { downloadExcel3Sheet } from '../lib/backupExport.js';
import { sessionCan } from '../lib/capability.js';
import RecordsTab from '../components/reports/RecordsTab.jsx';
import MatrixTab from '../components/reports/MatrixTab.jsx';
import WorkHoursTab from '../components/reports/WorkHoursTab.jsx';
import { ReportLeavesTab, ReportOvertimeTab } from '../components/reports/RequestReportTabs.jsx';

const TAB_ON = 'px-4 py-2 rounded-xl text-xs font-bold bg-white text-slate-900 shadow-sm transition';
const TAB_OFF = 'px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition';
const TABS = [
  { key: 'records', id: 'btn-tab-records', label: 'Record Absen', perm: 'perm_rep_records' },
  { key: 'matrix', id: 'btn-tab-matrix', label: 'Rekap Matriks', perm: 'perm_rep_matrix' },
  { key: 'workhours', id: 'btn-tab-workhours', label: 'Rekap Jam Kerja', perm: 'perm_rep_workhours' },
  { key: 'leaves', id: 'btn-tab-report-leaves', label: 'Rekap Pengajuan', perm: 'perm_rep_leaves' },
  { key: 'overtime', id: 'btn-tab-report-overtime', label: 'Rekap Lembur', perm: 'perm_rep_ot' },
];

export default function ReportsView({ session }) {
  const allowed = TABS.filter((t) => sessionCan(session, t.perm));
  const [tab, setTab] = useState(() => allowed[0]?.key ?? 'records'); // legacy: fallback ke tab pertama yang diizinkan
  const canBackup = sessionCan(session); // Admin / Manager (server: requireCapability())
  const [excelBusy, setExcelBusy] = useState(false);
  const excel3Sheet = async () => {
    setExcelBusy(true);
    try {
      const r = await downloadExcel3Sheet('CURRENT', session.warehouse);
      if (!r) window.alert('Belum ada data absensi, pengajuan, atau lembur untuk diekspor.');
    } catch (err) {
      window.alert(err.message);
    } finally {
      setExcelBusy(false);
    }
  };

  return (
    <div id="view-reports-group" className="view-panel space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight">
            Laporan &amp; Rekapitulasi Absensi (<span id="reports-wh-title" className="text-slate-900 font-black">Gudang {session.warehouse}</span>)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Record riwayat kehadiran harian, Rekap Matriks, Jam Kerja, Pengajuan &amp; Lembur</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-200/80 p-1.5 rounded-2xl border border-slate-300 flex-wrap gap-1">
            {TABS.map((t) => (
              <button key={t.key} type="button" id={t.id} onClick={() => setTab(t.key)} className={`${tab === t.key ? TAB_ON : TAB_OFF}${allowed.includes(t) ? '' : ' hidden'}`}>{t.label}</button>
            ))}
          </div>
          {canBackup && (
            <button type="button" id="btn-reports-excel-3sheet" onClick={excel3Sheet} disabled={excelBusy} title="Unduh 1 file Excel (.xlsx) berisi 3 sheet: RECORD ABSEN, REKAP PENGAJUAN, REKAP LEMBUR" className="h-10 px-4 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-60 disabled:cursor-wait">
              <span>{excelBusy ? 'Menyiapkan Excel...' : 'Download Excel 3-Sheet'}</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'records' && allowed.some((t) => t.key === 'records') && <RecordsTab key={session.warehouse} session={session} />}
      {tab === 'matrix' && allowed.some((t) => t.key === 'matrix') && <MatrixTab key={session.warehouse} session={session} />}
      {tab === 'workhours' && allowed.some((t) => t.key === 'workhours') && <WorkHoursTab key={session.warehouse} session={session} />}
      {tab === 'leaves' && allowed.some((t) => t.key === 'leaves') && <ReportLeavesTab key={session.warehouse} session={session} />}
      {tab === 'overtime' && allowed.some((t) => t.key === 'overtime') && <ReportOvertimeTab key={session.warehouse} session={session} />}
    </div>
  );
}
