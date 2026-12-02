// Klien API: semua panggilan ke backend lewat sini (URL relatif /api/..., token Bearer dari sesi).
// Respons error backend: { ok: false, error }. Status 401 = sesi habis -> listener onUnauthorized (logout).

const TOKEN_KEY = 'wfm_session_token';
let unauthorizedHandler = null;

export const tokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // localStorage diblokir — sesi hanya bertahan selama tab terbuka
    }
  },
};

export function onUnauthorized(fn) {
  unauthorizedHandler = fn;
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, auth = true, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = tokenStore.get();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal, cache: 'no-store' });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || data?.ok === false) {
    const message = data?.error || `Terjadi kesalahan (HTTP ${res.status})`;
    if (res.status === 401 && auth && token && unauthorizedHandler) unauthorizedHandler(message);
    throw new ApiError(res.status, message);
  }
  return data;
}
