// Helper bersama layar Pengajuan (cuti) & Lembur.
import { api } from './api.js';

/** getLocalDateString() legacy — tanggal kalender WIB. */
export const todayWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

/** Awal & akhir bulan berjalan (WIB), seperti nilai awal filter di legacy. */
export function monthRangeWib() {
  const t = todayWib();
  const [y, m] = t.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { first: `${y}-${mm}-01`, last: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

export const rupiah = (n) => (Number(n) || 0).toLocaleString('id-ID');

/** Setujui / tolak lewat server; pesan hasil = alert() legacy. */
export async function decide(kind, id, action, done) {
  try {
    const r = await api(`/api/${kind}/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { action } });
    window.alert(r.message);
  } catch (err) {
    window.alert(err.message);
  }
  done();
}

/** calculateOvertimeNominal() legacy — hanya untuk badge estimasi; nominal resmi dihitung server. */
export function calculateOvertime(dayType, startTime, endTime) {
  const [sh, sm] = (startTime || '17:00').split(':').map(Number);
  const [eh, em] = (endTime || '22:00').split(':').map(Number);
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  const totalHours = Math.round((diff / 60) * 10) / 10;
  let effectiveHours = totalHours;
  let nominal;
  if (dayType === 'hari_kerja') {
    if (totalHours >= 5) effectiveHours = totalHours - 1;
    nominal = effectiveHours === 4 ? 125000 : Math.round(effectiveHours * (125000 / 4));
  } else {
    nominal = 120000;
  }
  return { totalHours, effectiveHours, nominal };
}
