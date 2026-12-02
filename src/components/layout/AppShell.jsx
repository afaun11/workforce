// Kerangka aplikasi setelah login — markup & kelas dari legacy/index.html (#app-container):
//   header (baris 1245-1313), sidebar #app-sidebar (1322-1416), main (1419), #mobile-bottom-nav (3472-3493).
// Logika: applyRolePermissions(), switchView(), toggleSidebarCollapse(), toggleMobileSidebar(),
// switchActiveWarehouse(), updateNavbarBrand(), handleLogout().
// Dihapus sesuai keputusan owner: tombol Cloud Sync, status Google Sheet, menu "Database Cloud 24/7".
import { useEffect, useRef, useState } from 'react';
import {
  BarChart3, Clock, Contact, FileText, LayoutDashboard, LogOut, ScanLine, ShieldCheck, UserCog, UserRound, Users, Volume2,
} from 'lucide-react';
import { useSession } from '../../context/SessionContext.jsx';
import { menuAccess, navbarIdentity } from '../../lib/navigation.js';
import { sidebarPref } from '../../lib/ui.js';
import { WarehouseLogo } from '../brand/WarehouseLogo.jsx';
import { companyName } from '../../lib/brand.js';

const LINK_IDLE = 'sidebar-link w-full text-left px-3 py-2.5 rounded-xl text-[13px] lg:text-xs font-medium text-slate-400 hover:text-white transition flex items-center gap-3';
const LINK_ACTIVE = 'sidebar-link is-active w-full text-left px-3 py-2.5 rounded-xl text-[13px] lg:text-xs font-bold text-white shadow-sm transition flex items-center gap-3';
const MOB_ACTIVE = 'flex flex-col items-center justify-center p-1.5 rounded-xl text-slate-900 transition flex-1 cursor-pointer font-bold';
const MOB_IDLE = 'flex flex-col items-center justify-center p-1.5 rounded-xl text-slate-500 hover:text-slate-900 transition flex-1 cursor-pointer font-normal';
const WH_BTN_ACTIVE = 'px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold bg-slate-900 text-white shadow-2xs';
const WH_BTN_IDLE = 'px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900';

function SidebarLink({ view, active, onSelect, icon: Icon, title, children }) {
  return (
    <button type="button" onClick={() => onSelect(view)} id={`nav-${view}`} title={title} className={active === view ? LINK_ACTIVE : LINK_IDLE} aria-current={active === view ? 'page' : undefined}>
      <Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
      <span className="sidebar-text">{children}</span>
    </button>
  );
}

/** Satu kelompok menu: garis pemisah tipis + judul (judul disembunyikan saat panel dikecilkan). */
function SidebarGroup({ title, first = false, children }) {
  return (
    <div className={first ? 'space-y-1' : 'space-y-1 pt-3 mt-3 border-t border-slate-800'}>
      <p className="sidebar-heading px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
      {children}
    </div>
  );
}

const isDesktop = () => window.matchMedia('(min-width: 1024px)').matches;

const MOBILE_ICONS = {
  dashboard: <><rect width="7" height="9" x="3" y="3" rx="1" /><rect width="7" height="5" x="14" y="3" rx="1" /><rect width="7" height="9" x="14" y="12" rx="1" /><rect width="7" height="5" x="3" y="16" rx="1" /></>,
  attendance: <><path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></>,
  leaves: <><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" /><polyline points="14 2 14 8 20 8" /></>,
  overtime: <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>,
};

function MobileNavButton({ id, label, iconKey, className, onClick }) {
  return (
    <button type="button" onClick={onClick} id={id} className={className}>
      <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{MOBILE_ICONS[iconKey]}</svg>
      <span className="text-[10px] font-bold mt-0.5">{label}</span>
    </button>
  );
}

const OUTSIDE_CONTAINER = ['settings', 'permissions'];

export default function AppShell({ view, onNavigate, onOpenAudio, children }) {
  const { session, loginWarehouse, logout, switchWarehouse } = useSession();
  const [collapsed, setCollapsed] = useState(() => sidebarPref.get());
  const [mobileOpen, setMobileOpen] = useState(false);
  const access = menuAccess(session);
  const identity = navbarIdentity(session);
  const activeWh = session.warehouse;
  const allowed = session.allowedWarehouses ?? [activeWh];

  // body.is-scanner-mode: CSS lama menyembunyikan sidebar & navigasi bawah untuk akun scanner
  useEffect(() => {
    document.body.classList.toggle('is-scanner-mode', access.isScanner);
    return () => document.body.classList.remove('is-scanner-mode');
  }, [access.isScanner]);

  const navigate = (target) => {
    setMobileOpen(false); // closeMobileSidebar()
    onNavigate(target);
  };

  const toggleCollapse = () => {
    setCollapsed((c) => {
      sidebarPref.set(!c);
      return !c;
    });
  };

  // Satu tombol menu (hamburger di header): desktop = kecilkan/lebarkan panel, HP/tablet = buka/tutup laci
  const toggleMenu = () => (isDesktop() ? toggleCollapse() : setMobileOpen((o) => !o));
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMobileOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  // Pindah halaman: kembali ke atas (konten baru masuk dengan animasi ringan, lihat styles/motion.css)
  const mainRef = useRef(null);
  useEffect(() => {
    mainRef.current?.scrollTo?.({ top: 0 });
  }, [view]);

  const onSwitchWarehouse = async (wh) => {
    if (wh === activeWh) return;
    try {
      await switchWarehouse(wh);
    } catch (err) {
      window.alert(err.status === 403 ? `Akses Ditolak: Akun Anda tidak memiliki izin untuk membuka Gudang ${wh}.` : err.message);
    }
  };

  return (
    <div id="app-container" className="flex flex-1 flex-col h-screen max-h-screen overflow-hidden">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-xs px-3 sm:px-4 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 no-print flex-shrink-0">
        {/* HP (< sm): nama 1 baris (terpotong "…"), lencana di baris kedua, tanpa tagline; desktop sama seperti legacy */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          {!access.isScanner && (
            <button id="btn-mobile-sidebar-toggle" type="button" onClick={toggleMenu} className="p-2 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition flex items-center justify-center shrink-0 cursor-pointer shadow-xs" title="Buka / Tutup Menu Navigasi" aria-label="Buka / Tutup Menu Navigasi" aria-controls="app-sidebar" aria-expanded={isDesktop() ? !collapsed : mobileOpen}>
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
          )}
          <div id="nav-logo-box" className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white border border-slate-200 p-1 flex items-center justify-center shadow-xs overflow-hidden shrink-0 relative">
            <div id="nav-logo-container" className="w-full h-full flex items-center justify-center">
              <WarehouseLogo warehouse={activeWh} size={34} />
            </div>
          </div>
          <div className="min-w-0 overflow-hidden">
            <h1 className="font-black text-xs sm:text-base leading-none text-slate-900 flex items-center gap-1 sm:gap-1.5 flex-wrap">
              <span id="nav-company-name" className="basis-full sm:basis-auto truncate pb-0.5 sm:pb-0">{companyName(activeWh)}</span>
              <span className="inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap">
                <span id="user-warehouse-badge" className="px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold rounded bg-slate-100 text-slate-800 border border-slate-200"><span className="hidden sm:inline">GUDANG {loginWarehouse ?? activeWh}</span><span className="sm:hidden">{activeWh}</span></span>
                <span id="user-role-badge" className="px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold rounded bg-slate-900 text-white">{(session.user.role || 'STAFF').toUpperCase()}</span>
              </span>
            </h1>
            <p className="hidden sm:block text-[10px] sm:text-[11px] text-slate-500 font-medium mt-0.5">Workforce Management System</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Suara Notif di HP: lewat Profil > Pengaturan Suara */}
          {access.audio && (
            <button id="nav-btn-audio-admin" type="button" onClick={onOpenAudio} className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold transition shadow-xs" title="Pengaturan Suara Notifikasi Presensi (Khusus Admin)">
              <span>Suara Notif</span>
            </button>
          )}

          {/* HP (< sm): pemilih gudang pindah ke menu ☰ supaya nama perusahaan tidak terpotong */}
          {!access.isScanner && (
            <div id="wh-switcher-box" className="hidden sm:flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              {['MBI', 'MAI'].filter((wh) => allowed.includes(wh)).map((wh) => (
                <button key={wh} type="button" onClick={() => onSwitchWarehouse(wh)} id={`wh-btn-${wh.toLowerCase()}`} className={wh === activeWh ? WH_BTN_ACTIVE : WH_BTN_IDLE} aria-pressed={wh === activeWh}>{wh}</button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 border-l border-slate-200">
            <div className="text-right hidden sm:block">
              <p id="nav-user-name" className="text-xs font-bold text-slate-800 leading-tight">{identity.name}</p>
              <p id="nav-user-dept" className="text-[11px] text-slate-500">{identity.dept}</p>
            </div>
            {!access.isScanner && (
              <button id="nav-btn-settings" type="button" onClick={() => navigate('settings')} className="p-2 sm:px-2.5 sm:py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition" title="Pengaturan Profil & Akun" aria-label="Profil">
                <UserRound className="w-4 h-4 sm:hidden" aria-hidden="true" />
                <span className="hidden sm:inline">Profil</span>
              </button>
            )}
            <button type="button" onClick={logout} className="p-2 sm:px-2.5 sm:py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 transition" title="Logout" aria-label="Logout">
              <LogOut className="w-4 h-4 sm:hidden" aria-hidden="true" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* App Body: Sidebar + Main Content */}
      <div className="flex-1 flex overflow-hidden relative">
        {mobileOpen && <div id="mobile-sidebar-backdrop" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs lg:hidden motion-fade-in" aria-hidden="true" />}

        {!access.isScanner && (
          <aside id="app-sidebar" className={`w-64 bg-slate-900 text-slate-300 flex flex-col p-3 border-r border-slate-800 no-print flex-shrink-0 custom-scroll overflow-y-auto${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-mobile-open' : ''}`} aria-label="Menu Navigasi">
            {/* HP/tablet: kepala laci = merek + akun (header HP tidak menampilkan nama pengguna) */}
            <div className="lg:hidden flex items-center gap-3 px-1 pb-3 mb-3 border-b border-slate-800">
              <div className="w-10 h-10 rounded-xl bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden">
                <WarehouseLogo warehouse={activeWh} size={32} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-black text-sm text-white leading-tight truncate">{companyName(activeWh)}</p>
                <p className="text-[11px] text-slate-400 truncate">{identity.name} · {identity.dept}</p>
              </div>
              <button type="button" onClick={() => setMobileOpen(false)} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0" aria-label="Tutup Menu">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <nav className="flex-1" aria-label="Menu utama">
              {/* HP: pemilih gudang (di layar lebar ada di header) — hanya bila akun boleh membuka > 1 gudang */}
              {allowed.length > 1 && (
                <div className="sm:hidden pb-3">
                  <p className="sidebar-heading px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Gudang Aktif</p>
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-800 p-1 rounded-xl border border-slate-700">
                    {['MBI', 'MAI'].filter((wh) => allowed.includes(wh)).map((wh) => (
                      <button key={wh} type="button" onClick={() => { onSwitchWarehouse(wh); setMobileOpen(false); }} className={wh === activeWh ? 'py-2 rounded-lg text-xs font-black bg-white text-slate-900 shadow-2xs' : 'py-2 rounded-lg text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-700'} aria-pressed={wh === activeWh}>
                        Gudang {wh}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <SidebarGroup title="Presensi & Operasional" first>
                {access.dashboard && <SidebarLink view="dashboard" active={view} onSelect={navigate} icon={LayoutDashboard} title="Dashboard">Dashboard</SidebarLink>}
                <SidebarLink view="attendance" active={view} onSelect={navigate} icon={ScanLine} title="Absensi Barcode">Absensi Barcode</SidebarLink>
              </SidebarGroup>

              {access.hasAnyAdminMenu && (
                <div id="admin-menu-section">
                  {(access.leaves || access.overtime) && (
                    <SidebarGroup title="Pengajuan & Lembur">
                      {access.leaves && <SidebarLink view="leaves" active={view} onSelect={navigate} icon={FileText} title="Form Pengajuan">Form Pengajuan</SidebarLink>}
                      {access.overtime && <SidebarLink view="overtime" active={view} onSelect={navigate} icon={Clock} title="Input & Rekap Lembur">Input &amp; Rekap Lembur</SidebarLink>}
                    </SidebarGroup>
                  )}
                  {(access.employees || access.idcard) && (
                    <SidebarGroup title="Manajemen Karyawan">
                      {access.employees && <SidebarLink view="employees" active={view} onSelect={navigate} icon={Users} title="Data Karyawan">Data Karyawan</SidebarLink>}
                      {access.idcard && <SidebarLink view="idcard" active={view} onSelect={navigate} icon={Contact} title="Kartu ID Karyawan">Kartu ID Karyawan</SidebarLink>}
                    </SidebarGroup>
                  )}
                  {access['reports-group'] && (
                    <SidebarGroup title="Laporan & Rekapitulasi">
                      <SidebarLink view="reports-group" active={view} onSelect={navigate} icon={BarChart3} title="Laporan & Rekap Absensi">Laporan &amp; Rekap Absensi</SidebarLink>
                    </SidebarGroup>
                  )}
                </div>
              )}

              <div id="system-settings-section">
                <SidebarGroup title="Sistem & Pengaturan">
                  {access.permissions && <SidebarLink view="permissions" active={view} onSelect={navigate} icon={ShieldCheck} title="Pengaturan Hak Akses Akun">Hak Akses Akun</SidebarLink>}
                  {access.audio && (
                    <button type="button" onClick={() => { setMobileOpen(false); onOpenAudio(); }} id="nav-btn-audio-settings" title="Pengaturan Suara Notifikasi (Khusus Admin)" className={LINK_IDLE}>
                      <Volume2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                      <span className="sidebar-text">Suara Notifikasi</span>
                    </button>
                  )}
                  <SidebarLink view="settings" active={view} onSelect={navigate} icon={UserCog} title="Pengaturan Akun">Pengaturan Akun</SidebarLink>
                </SidebarGroup>
              </div>
            </nav>
          </aside>
        )}

        {/* Main Content Area */}
        <main ref={mainRef} className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {/* Legacy: #view-settings & #view-permissions berada DI LUAR wadah max-w-7xl (anak langsung <main>, akibat
              struktur tag lama) — tanpa margin atas dan Hak Akses selebar <main>. */}
          {OUTSIDE_CONTAINER.includes(view) ? <div key={view} className="page-enter">{children}</div> : (
          <div className="max-w-7xl mx-auto space-y-6">
            {/* Legacy: semua .view-panel bersaudara dalam wadah space-y-6 ini dan panel tersembunyi (class "hidden",
                bukan atribut [hidden]) tetap dihitung selektor Tailwind, jadi setiap layar KECUALI view-dashboard
                (panel pertama) mendapat margin atas 24px. Saudara tersembunyi ini meniru aturan yang sama. */}
            {view !== 'dashboard' && <div className="hidden" aria-hidden="true" />}
            <div key={view} className="page-enter">{children}</div>
          </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      {!access.isScanner && (
        <nav id="mobile-bottom-nav" className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 flex items-center justify-around shadow-lg no-print" aria-label="Navigasi Bawah">
          {access.dashboard && <MobileNavButton id="mob-nav-dashboard" label="Dashboard" iconKey="dashboard" className={view === 'dashboard' ? MOB_ACTIVE : MOB_IDLE} onClick={() => navigate('dashboard')} />}
          <MobileNavButton id="mob-nav-attendance" label="Absensi" iconKey="attendance" className={view === 'attendance' ? MOB_ACTIVE : MOB_IDLE} onClick={() => navigate('attendance')} />
          {access.leaves && <MobileNavButton id="mob-nav-leaves" label="Pengajuan" iconKey="leaves" className={view === 'leaves' ? MOB_ACTIVE : MOB_IDLE} onClick={() => navigate('leaves')} />}
          {access.overtime && <MobileNavButton id="mob-nav-overtime" label="Lembur" iconKey="overtime" className={view === 'overtime' ? MOB_ACTIVE : MOB_IDLE} onClick={() => navigate('overtime')} />}
        </nav>
      )}
    </div>
  );
}
