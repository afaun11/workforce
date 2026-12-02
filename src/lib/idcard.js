// Kartu ID karyawan — port dari legacy/index.html: getQrCodeUrl() (dulu api.qrserver.com; sekarang QR dibuat di browser,
// isi & tingkat koreksi sama: teks NIK, ECC "L", margin 1) dan generateIDCardCanvas() (PNG HD 640x1020, digambar persis
// sama dengan aplikasi lama).
import QRCode from 'qrcode';

const qrCache = new Map();

/** QR (PNG data URL) untuk teks — pengganti https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=...&margin=1 */
export async function qrDataUrl(text, size = 220) {
  const key = `${size}|${text}`;
  if (!qrCache.has(key)) {
    qrCache.set(key, QRCode.toDataURL(String(text || '-'), { errorCorrectionLevel: 'L', margin: 1, width: size, color: { dark: '#000000', light: '#ffffff' } }));
  }
  return qrCache.get(key);
}

const loadImage = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** generateIDCardCanvas(user) — user = { name, nik, dept, warehouse }. */
export async function generateIDCardCanvas(user) {
  const canvas = document.createElement('canvas');
  const W = 640;
  const H = 1020;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const isMBI = user.warehouse === 'MBI';
  const primary = isMBI ? '#0284c7' : '#7c3aed';
  const dark = isMBI ? '#0369a1' : '#6d28d9';
  const lightBg = isMBI ? '#e0f2fe' : '#ede9fe';

  ctx.fillStyle = '#ffffff';
  rr(ctx, 0, 0, W, H, 36);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  rr(ctx, 2.5, 2.5, W - 5, H - 5, 34);
  ctx.stroke();

  ctx.save();
  rr(ctx, 0, 0, W, H, 36);
  ctx.clip();

  // Header gradien
  const grad = ctx.createLinearGradient(0, 0, W, 130);
  grad.addColorStop(0, dark);
  grad.addColorStop(1, primary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 130);
  ctx.fillStyle = isMBI ? '#bae6fd' : '#fbcfe8';
  ctx.font = 'bold 15px "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('WORKFORCE MANAGEMENT', 32, 42);

  // Badge gudang
  const bW = 100;
  const bH = 48;
  const bX = W - 32 - bW;
  const bY = 56;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  rr(ctx, bX, bY, bW, bH, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px monospace, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(user.warehouse, bX + bW / 2, bY + bH / 2);

  // Logo perusahaan (pil putih)
  ctx.fillStyle = '#ffffff';
  rr(ctx, 32, 56, 340, 48, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.save();
  ctx.translate(44, 61);
  ctx.scale(0.58, 0.58);
  if (isMBI) {
    ctx.save();
    ctx.translate(6, 6);
    ctx.scale(0.27, 0.27);
    ctx.fillStyle = '#F7B200';
    ctx.beginPath();
    ctx.arc(100, 38, 28, 0, Math.PI * 2);
    ctx.fill();
    for (const [cx, deg, color] of [[128, 45, '#24D3E3'], [72, -45, '#EE1D78']]) {
      ctx.save();
      ctx.translate(cx, 114);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.fillStyle = color;
      rr(ctx, -31, -67, 62, 134, 31);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = '#0B4B8A';
    ctx.font = '800 30px "Plus Jakarta Sans", "Segoe UI", Montserrat, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Medika Bina Investama', 70, 44);
  } else {
    ctx.fillStyle = '#FDB913';
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(8, 22, 28, 14, 7);
      ctx.roundRect(22, 22, 14, 28, 7);
    } else {
      ctx.rect(8, 22, 28, 14);
      ctx.rect(22, 22, 14, 28);
    }
    ctx.fill();
    ctx.fillStyle = '#E30638';
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(22, 8, 14, 28, 7);
      ctx.roundRect(22, 22, 28, 14, 7);
    } else {
      ctx.rect(22, 8, 14, 28);
      ctx.rect(22, 22, 28, 14);
    }
    ctx.fill();
    ctx.beginPath();
    ctx.arc(29, 29, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E30638';
    ctx.font = '800 30px "Plus Jakarta Sans", "Segoe UI", Montserrat, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Medika Akses Investama', 68, 44);
  }
  ctx.restore();

  // Avatar inisial
  const aX = W / 2;
  const aY = 210;
  const aR = 56;
  ctx.strokeStyle = primary;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(aX, aY, aR + 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f0fdfa';
  ctx.beginPath();
  ctx.arc(aX, aY, aR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dark;
  ctx.font = '900 52px "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((user.name || 'U').charAt(0).toUpperCase(), aX, aY + 2);

  // Nama
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'alphabetic';
  const displayName = (user.name || 'NAMA KARYAWAN').toUpperCase();
  ctx.font = displayName.length > 22 ? '900 24px "Segoe UI", Roboto, sans-serif' : '900 30px "Segoe UI", Roboto, sans-serif';
  ctx.fillText(displayName, W / 2, 320);

  // Pil departemen + NIK
  const deptText = (user.dept || 'STAFF').toUpperCase();
  ctx.font = 'bold 20px "Segoe UI", Roboto, sans-serif';
  const dW = Math.max(120, ctx.measureText(deptText).width + 36);
  const nikText = user.nik || '-';
  ctx.font = 'bold 22px monospace, sans-serif';
  const nW = Math.max(140, ctx.measureText(nikText).width + 36);
  const pH = 38;
  const startX = (W - (dW + 14 + nW)) / 2;
  const pY = 345;
  ctx.fillStyle = lightBg;
  rr(ctx, startX, pY, dW, pH, 10);
  ctx.fill();
  ctx.strokeStyle = isMBI ? '#bae6fd' : '#ddd6fe';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = primary;
  ctx.font = '800 20px "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(deptText, startX + dW / 2, pY + 26);
  const nX = startX + dW + 14;
  ctx.fillStyle = '#f8fafc';
  rr(ctx, nX, pY, nW, pH, 10);
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.font = '900 22px monospace, sans-serif';
  ctx.fillText(nikText, nX + nW / 2, pY + 27);

  // Garis pemisah
  const divY = 422;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(35, divY);
  ctx.lineTo(210, divY);
  ctx.moveTo(430, divY);
  ctx.lineTo(605, divY);
  ctx.stroke();
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 15px "Segoe UI", Roboto, sans-serif';
  ctx.fillText('BARCODE ABSENSI', W / 2, divY + 5);

  // Kotak QR
  const qbW = 400;
  const qbH = 460;
  const qbX = (W - qbW) / 2;
  const qbY = 455;
  ctx.fillStyle = '#f8fafc';
  rr(ctx, qbX, qbY, qbW, qbH, 24);
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.stroke();
  const qS = 340;
  const qX = (W - qS) / 2;
  const qY = qbY + 22;
  ctx.fillStyle = '#ffffff';
  rr(ctx, qX - 10, qY - 10, qS + 20, qS + 20, 16);
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.stroke();
  const qr = await loadImage(await qrDataUrl(user.nik, 340));
  if (qr) ctx.drawImage(qr, qX, qY, qS, qS);
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 18px "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Scan saat Masuk & Pulang Kerja', W / 2, qbY + qbH - 28);

  // Footer
  const fY = H - 55;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, fY, W, 55);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, fY);
  ctx.lineTo(W, fY);
  ctx.stroke();
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 15px "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`KARTU IDENTITAS RESMI • ${isMBI ? 'MEDIKA BINA INVESTAMA' : 'MEDIKA AKSES INVESTAMA'}`, W / 2, fY + 34);
  ctx.restore();
  return canvas;
}

export const cardFileName = (u) => `ID_Card_${u.nik}_${String(u.name || '').replace(/\s+/g, '_')}.png`;

/** Unduh blob/dataURL sebagai file. */
export function downloadHref(href, filename) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
