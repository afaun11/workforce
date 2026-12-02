// Log event keamanan (OWASP ASVS V16, standar halodoc-vibe-coding).
// Satu baris JSON per event ke stdout/stderr (Docker: `docker compose logs app`). TIDAK pernah berisi password,
// token, atau NIK mentah: NIK hanya sebagai sidik SHA-256 pendek supaya percobaan berulang bisa dikaitkan.
import crypto from 'node:crypto';
import { clientIp } from './rate_limit.js';

/** Sidik identitas (12 hex SHA-256) — bukan data mentah, tetap bisa dicocokkan antar baris log. */
export const idFingerprint = (value) =>
  value ? crypto.createHash('sha256').update(String(value).toLowerCase(), 'utf8').digest('hex').slice(0, 12) : null;

const WARN_EVENTS = new Set(['login_failed', 'access_denied', 'unauthorized', 'rate_limited', 'session_expired']);

/**
 * @param {string} event   mis. 'login_failed', 'access_denied', 'user_deleted'
 * @param {import('express').Request} req
 * @param {Record<string, unknown>} [extra]  data non-rahasia (id user target, status, ...)
 */
export function securityLog(event, req, extra = {}) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    type: 'security',
    event,
    ip: req ? clientIp(req) : null,
    path: req?.path ? String(req.path).slice(0, 128) : null,
    user_id: req?.user?.id ?? null,
    ...extra,
  });
  if (WARN_EVENTS.has(event)) console.warn(line);
  else console.log(line);
}
