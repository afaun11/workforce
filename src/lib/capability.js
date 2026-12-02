// Pola aplikasi lama `isAdmin || isManager || hasPermission(key)` untuk menampilkan tombol (server tetap mengecek).
import { useCallback } from 'react';

export const sessionCan = (session, ...keys) => {
  const role = session?.user?.role;
  return role === 'admin' || role === 'superadmin' || role === 'manager' || keys.some((k) => session?.permissions?.[k] === true);
};

export function useCapability(session) {
  return useCallback((...keys) => sessionCan(session, ...keys), [session]);
}
