import { securityLog } from './security_log.js';

// Helper error HTTP. Handler melempar HttpError; errorHandler (paling akhir) menulis JSON-nya.
// Bentuk respons error: { "ok": false, "error": "..." }.

export class HttpError extends Error {
  /** @param {number} status  @param {string} message pesan aman untuk pengguna */
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function fail(message, status = 400) {
  throw new HttpError(status, message);
}

/** Kesalahan input yang dilempar di dalam transaksi -> 400 dengan pesan ini (aman ditampilkan). */
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

/** Middleware error terakhir. Error tak terduga tidak pernah membocorkan detail (stack, SQL) ke klien. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    if (err.status === 401 || err.status === 403 || err.status === 429) {
      const event = req.securityNote ?? { 401: 'unauthorized', 403: 'access_denied', 429: 'rate_limited' }[err.status];
      securityLog(event, req, { status: err.status, ...(req.securityExtra ?? {}) });
    }
    res.status(err.status).json({ ok: false, error: err.message });
    return;
  }
  if (err instanceof ValidationError) {
    res.status(400).json({ ok: false, error: err.message });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ ok: false, error: 'Data terlalu besar' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ ok: false, error: 'Format data tidak valid' });
    return;
  }
  console.error('[server] Unhandled:', err);
  res.status(500).json({ ok: false, error: 'Terjadi kesalahan pada server' });
}
