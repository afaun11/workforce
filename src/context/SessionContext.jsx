// Sesi login: menyimpan token + data sesi dari backend (user, gudang aktif, izin efektif).
// Pengganti window.currentUser / wfm_active_session aplikasi lama. Izin di sini HANYA untuk menyembunyikan
// menu/tombol — semua pengecekan sesungguhnya ada di server.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, onUnauthorized, tokenStore } from '../lib/api.js';

const SessionContext = createContext(null);

// Aplikasi lama (startInactivityTracker): logout otomatis setelah 45 menit tanpa interaksi.
const INACTIVITY_TIMEOUT_MS = 45 * 60 * 1000;
const KEEPALIVE_MS = 5 * 60 * 1000; // segarkan sesi server bila pengguna aktif tapi tidak memanggil API
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null); // { user, warehouse, allowedWarehouses, permissions, isScanner, mustChangePassword }
  const [loginWarehouse, setLoginWarehouse] = useState(null); // badge "GUDANG X" = gudang saat login
  const [booting, setBooting] = useState(() => !!tokenStore.get());
  const [notice, setNotice] = useState(null); // pesan untuk layar login (mis. sesi berakhir)
  const pendingPasswordRef = useRef(null); // password yang baru diketik saat login (untuk ganti password wajib)
  const lastActivityRef = useRef(0); // diisi saat sesi dimulai (applySession)
  const lastKeepAliveRef = useRef(0);

  const clearSession = useCallback((message) => {
    tokenStore.set(null);
    pendingPasswordRef.current = null;
    setSession(null);
    setLoginWarehouse(null);
    if (message) setNotice({ tone: 'amber', text: message });
  }, []);

  const applySession = useCallback((data, { fromLogin = false } = {}) => {
    const { token, ok: _ok, ...rest } = data;
    if (token) tokenStore.set(token);
    setSession(rest);
    if (fromLogin || !loginWarehouse) setLoginWarehouse(rest.warehouse);
    lastActivityRef.current = Date.now();
    lastKeepAliveRef.current = Date.now();
  }, [loginWarehouse]);

  // Pulihkan sesi saat halaman dibuka ulang (aplikasi lama: triggerFastAutoLogin)
  useEffect(() => {
    onUnauthorized((message) => clearSession(message));
    if (!tokenStore.get()) return undefined;
    const ctrl = new AbortController();
    api('/api/auth/me', { signal: ctrl.signal })
      .then((data) => applySession(data, { fromLogin: true }))
      .catch((err) => {
        if (err?.name !== 'AbortError') tokenStore.set(null);
      })
      .finally(() => setBooting(false));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya sekali saat aplikasi dibuka
  }, []);

  // Pengawas tidak aktif 45 menit + keep-alive sesi server
  useEffect(() => {
    if (!session) return undefined;
    const record = () => {
      lastActivityRef.current = Date.now();
    };
    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, record, { passive: true }));
    const timer = setInterval(() => {
      const now = Date.now();
      if (now - lastActivityRef.current >= INACTIVITY_TIMEOUT_MS) {
        api('/api/auth/logout', { method: 'POST' }).catch(() => {});
        clearSession('Sesi login berakhir karena tidak ada aktivitas selama 45 menit. Silakan login ulang.');
        return;
      }
      if (lastActivityRef.current > lastKeepAliveRef.current && now - lastKeepAliveRef.current >= KEEPALIVE_MS) {
        lastKeepAliveRef.current = now;
        api('/api/auth/me').catch(() => {});
      }
    }, 60_000);
    return () => {
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, record));
      clearInterval(timer);
    };
  }, [session, clearSession]);

  const login = useCallback(async ({ warehouse, identifier, password }) => {
    const data = await api('/api/auth/login', { method: 'POST', auth: false, body: { warehouse, identifier, password } });
    pendingPasswordRef.current = data.mustChangePassword ? password : null;
    setNotice(null);
    applySession(data, { fromLogin: true });
    return data;
  }, [applySession]);

  const scannerLogin = useCallback(async (warehouse) => {
    const data = await api('/api/auth/scanner-login', { method: 'POST', auth: false, body: { warehouse } });
    setNotice(null);
    applySession(data, { fromLogin: true });
    return data;
  }, [applySession]);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // sesi server mungkin sudah habis — tetap keluar di perangkat ini
    }
    clearSession(null);
  }, [clearSession]);

  const switchWarehouse = useCallback(async (warehouse) => {
    const data = await api('/api/auth/switch-warehouse', { method: 'POST', body: { warehouse } });
    applySession(data);
    return data;
  }, [applySession]);

  const changePassword = useCallback(async ({ currentPassword, newPassword }) => {
    const data = await api('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword: currentPassword ?? pendingPasswordRef.current ?? '', newPassword },
    });
    pendingPasswordRef.current = null;
    applySession(data);
    return data;
  }, [applySession]);

  // Muat ulang sesi dari server (setelah profil / hak akses diubah) — nama & izin di UI ikut terbarui.
  const refreshSession = useCallback(() => api('/api/auth/me').then((d) => applySession(d)).catch(() => {}), [applySession]);

  const can = useCallback((...keys) => !!session && keys.some((k) => session.permissions?.[k] === true), [session]);

  const value = useMemo(() => ({
    session,
    loginWarehouse,
    booting,
    notice,
    setNotice,
    hasPendingPassword: () => !!pendingPasswordRef.current,
    login,
    scannerLogin,
    logout,
    switchWarehouse,
    changePassword,
    refreshSession,
    can,
  }), [session, loginWarehouse, booting, notice, login, scannerLogin, logout, switchWarehouse, changePassword, refreshSession, can]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- hook pasangan provider
export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession harus dipakai di dalam <SessionProvider>');
  return ctx;
}
