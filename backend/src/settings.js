// Pengaturan (tahap 7): profil akun sendiri (handleSaveAccountSettings), tema warna sistem (setAppThemeByAdmin) dan
// suara notifikasi kustom (handleCustomAudioUpload / resetAudioToDefault). Legacy menyimpan suara di localStorage +
// Firebase; di sini satu tempat di PostgreSQL (app_settings) sehingga semua HP scanner otomatis memakai suara yang sama.
import { getDb } from './config.js';
import { HttpError, ValidationError } from './http.js';

export const THEMES = ['navy', 'emerald', 'indigo'];
const SOUND_KEYS = { success: 'sound_success', error: 'sound_error' };
const MAX_SOUND_BYTES = 2 * 1024 * 1024;
const DATA_URL_RE = /^data:(audio\/(?:mpeg|mp3|wav|x-wav|wave|ogg|mp4|x-m4a|m4a|aac|webm));base64,([A-Za-z0-9+/]+={0,2})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function putSetting(key, value, actorName) {
  await getDb()('app_settings').insert({ key, value: JSON.stringify(value), updated_by: actorName, updated_at: new Date().toISOString() })
    .onConflict('key').merge(['value', 'updated_by', 'updated_at']);
}

export async function setTheme(theme, actorName) {
  if (!THEMES.includes(theme)) throw new ValidationError('Tema tidak dikenal.');
  await putSetting('app_theme', theme, actorName);
  return theme;
}

/** Profil sendiri: nama, telepon, email. Nama baru ikut diperbarui di riwayat presensi / cuti / lembur (seperti legacy). */
export async function updateOwnProfile(user, body) {
  const name = String(body?.name ?? '').trim();
  const phone = String(body?.phone ?? '').trim();
  const email = String(body?.email ?? '').trim();
  if (!name) throw new ValidationError('Nama lengkap karyawan tidak boleh kosong!');
  if (name.length > 120 || phone.length > 30 || email.length > 120) throw new ValidationError('Isian terlalu panjang.');
  if (phone && !/^[0-9+\-\s()]+$/.test(phone)) throw new ValidationError('Nomor telepon tidak valid.');
  if (email && !EMAIL_RE.test(email)) throw new ValidationError('Alamat email tidak valid.');
  const db = getDb();
  await db.transaction(async (trx) => {
    await trx('users').where({ id: user.id }).update({ name, phone, email, updated_at: new Date().toISOString() });
    if (name !== user.name && user.nik) {
      for (const table of ['attendance', 'leaves', 'overtime']) {
        const rows = trx(table).whereRaw('upper(user_nik) = upper(?)', [user.nik]); // berparameter
        await rows.update({ user_name: name });
      }
    }
  });
  return { name, phone, email };
}

export async function getSounds() {
  const rows = await getDb()('app_settings').whereIn('key', Object.values(SOUND_KEYS)).select('key', 'value');
  const out = { success: null, error: null };
  for (const [kind, key] of Object.entries(SOUND_KEYS)) {
    const v = rows.find((r) => r.key === key)?.value;
    if (v && typeof v === 'object' && typeof v.dataUrl === 'string' && DATA_URL_RE.test(v.dataUrl)) out[kind] = { name: String(v.name || '').slice(0, 120), dataUrl: v.dataUrl };
  }
  return out;
}

export async function setSound(kind, body, actorName) {
  if (!SOUND_KEYS[kind]) throw new HttpError(404, 'Jenis suara tidak dikenal.');
  const name = String(body?.name ?? '').trim().slice(0, 120) || 'suara-kustom';
  const m = DATA_URL_RE.exec(String(body?.dataUrl ?? ''));
  if (!m) throw new ValidationError('Format file tidak didukung. Silakan pilih file audio berformat .mp3, .mpeg, .wav, .ogg, atau .m4a.');
  if (Buffer.byteLength(m[2], 'base64') > MAX_SOUND_BYTES) throw new ValidationError('Ukuran file terlalu besar (maksimal 2 MB). Silakan gunakan file audio ringkas / nada notifikasi.');
  await putSetting(SOUND_KEYS[kind], { name, dataUrl: m[0] }, actorName);
  return { name };
}

export async function resetSound(kind) {
  if (!SOUND_KEYS[kind]) throw new HttpError(404, 'Jenis suara tidak dikenal.');
  await getDb()('app_settings').where({ key: SOUND_KEYS[kind] }).del();
}
