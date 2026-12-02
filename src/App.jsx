// Akar aplikasi: layar login atau kerangka aplikasi, sesuai sesi.
// Perpindahan layar = state `view` (aplikasi lama juga satu halaman tanpa URL per menu: switchView()).
import { useEffect, useState } from 'react';
import { SessionProvider, useSession } from './context/SessionContext.jsx';
import LoginScreen from './components/auth/LoginScreen.jsx';
import ChangePasswordModal from './components/auth/ChangePasswordModal.jsx';
import AppShell from './components/layout/AppShell.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import UpdateBanner from './components/UpdateBanner.jsx';
import AttendanceView from './views/AttendanceView.jsx';
import EmployeesView from './views/EmployeesView.jsx';
import IdCardView from './views/IdCardView.jsx';
import DashboardView from './views/DashboardView.jsx';
import LeavesView from './views/LeavesView.jsx';
import ReportsView from './views/ReportsView.jsx';
import SettingsView from './views/SettingsView.jsx';
import PermissionsView from './views/PermissionsView.jsx';
import AudioSettingsModal from './components/settings/AudioSettingsModal.jsx';
import OvertimeView from './views/OvertimeView.jsx';
import { defaultView, resolveView } from './lib/navigation.js';
import { api } from './lib/api.js';
import { applyAppTheme } from './lib/ui.js';

function useSystemTheme() {
  // Tema warna = pengaturan sistem dari Admin/Manager (aplikasi lama: disinkron lewat cloud ke semua perangkat)
  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/ui-settings', { auth: false, signal: ctrl.signal })
      .then((d) => applyAppTheme(d.theme, true))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
}

function Workspace() {
  const { session } = useSession();
  const [view, setView] = useState(() => defaultView(session));
  const userKey = `${session.user.id}`;

  // Login ulang sebagai akun lain -> mulai dari layar bawaan akun itu
  const [lastUser, setLastUser] = useState(userKey);
  if (lastUser !== userKey) {
    setLastUser(userKey);
    setView(defaultView(session));
  }

  const [idCardNik, setIdCardNik] = useState('');
  // navigateToPendingApproval(): buka layar persetujuan dengan tab/filter "pending" (seq = paksa mount ulang)
  const [intent, setIntent] = useState(null);
  const navigate = (requested, nextIntent = null) => {
    const { view: target, denied } = resolveView(session, requested);
    if (denied) window.alert(denied);
    setIntent(nextIntent && target === requested ? { ...nextIntent, seq: Date.now() } : null);
    setView(target);
  };
  const openPending = (type) => navigate(type === 'overtime' ? 'overtime' : 'leaves', { type });
  // renderIDCardAndShow(nik): tombol "ID Card" di tabel karyawan
  const openIdCard = (nik) => {
    setIdCardNik(nik);
    navigate('idcard');
  };

  // openAudioSettingsModal(): Admin atau izin perm_sys_audio_settings
  const [audioOpen, setAudioOpen] = useState(false);
  const openAudio = () => {
    const isAdmin = session.user.role === 'admin' || session.user.role === 'superadmin';
    if (!isAdmin && session.permissions?.perm_sys_audio_settings !== true) {
      window.alert('Akses Ditolak: Pengaturan suara notifikasi presensi hanya dapat diakses oleh Akun Administrator atau akun yang memiliki izin.');
      return;
    }
    setAudioOpen(true);
  };

  return (
    <>
      <AppShell view={view} onNavigate={navigate} onOpenAudio={openAudio}>
        <ErrorBoundary resetKey={view}>
          {view === 'attendance' && <AttendanceView key={session.warehouse} session={session} />}
          {view === 'employees' && <EmployeesView key={session.warehouse} session={session} onOpenIdCard={openIdCard} />}
          {view === 'idcard' && <IdCardView key={`${session.warehouse}-${idCardNik}`} session={session} initialNik={idCardNik} />}
          {view === 'dashboard' && <DashboardView key={session.warehouse} session={session} onNavigate={navigate} onOpenPending={openPending} />}
          {view === 'settings' && <SettingsView key={session.warehouse} session={session} onOpenAudio={openAudio} />}
          {view === 'permissions' && <PermissionsView key={session.warehouse} session={session} />}
          {view === 'reports-group' && <ReportsView key={session.warehouse} session={session} />}
          {view === 'leaves' && <LeavesView key={`${session.warehouse}-${intent?.seq ?? ''}`} session={session} intent={intent} />}
          {view === 'overtime' && <OvertimeView key={`${session.warehouse}-${intent?.seq ?? ''}`} session={session} intent={intent} />}
        </ErrorBoundary>
      </AppShell>
      {audioOpen && <AudioSettingsModal onClose={() => setAudioOpen(false)} />}
      {session.mustChangePassword && <ChangePasswordModal />}
    </>
  );
}

function Root() {
  const { session, booting } = useSession();
  useSystemTheme();
  if (booting) return <div id="auth-container" className="min-h-screen bg-slate-900" aria-busy="true" />;
  return session ? <Workspace /> : <LoginScreen />;
}

export default function App() {
  return (
    <SessionProvider>
      <Root />
      <UpdateBanner />
    </SessionProvider>
  );
}
