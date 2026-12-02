// Tampilan kartu ID — inline style disalin dari legacy/index.html:
//   IdCardPreview  = #printable-id-card (baris 2801-2852) + renderIDCard()
//   IdCardExport   = createSingleCR80CardHTML(user, false) (kartu individual di modal "Download Semua")
//   IdCardPrint    = createSingleCR80CardHTML(user, true)  (lembar A4, satuan milimeter)
//   CompanyLogo    = getMBILogoHTML() / getMAILogoHTML()
import { useEffect, useState } from 'react';
import { qrDataUrl } from '../../lib/idcard.js';

// eslint-disable-next-line react-refresh/only-export-components -- hook kecil khusus kartu ID
export function useQr(text) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    if (text) qrDataUrl(text).then((u) => alive && setSrc(u));
    return () => {
      alive = false;
    };
  }, [text]);
  return src;
}

export function CompanyLogo({ warehouse, height = 20 }) {
  const isMBI = warehouse === 'MBI';
  return (
    <svg viewBox="0 0 460 66" style={{ height, width: 'auto', maxWidth: 180, display: 'block' }} fill="none" aria-label={isMBI ? 'Medika Bina Investama' : 'Medika Akses Investama'}>
      {isMBI ? (
        <g transform="translate(6, 4) scale(0.28)">
          <circle cx="100" cy="38" r="28" fill="#F7B200" />
          <rect x="97" y="47" width="62" height="134" rx="31" fill="#24D3E3" transform="rotate(45 128 114)" />
          <rect x="41" y="47" width="62" height="134" rx="31" fill="#EE1D78" transform="rotate(-45 72 114)" />
        </g>
      ) : (
        <g transform="translate(6, 6) scale(0.54)">
          <rect x="8" y="36" width="56" height="28" rx="14" fill="#FDB913" />
          <rect x="36" y="36" width="28" height="56" rx="14" fill="#FDB913" />
          <path d="M 36,22 A 14,14 0 0,1 64,22 L 64,36 L 78,36 A 14,14 0 0,1 78,64 L 50,64 A 14,14 0 0,1 36,50 Z" fill="#E30638" />
        </g>
      )}
      <text x="70" y="44" fontFamily="'Plus Jakarta Sans', 'Segoe UI', Montserrat, Roboto, sans-serif" fontWeight="800" fontSize="31" fill={isMBI ? '#0B4B8A' : '#E30638'} letterSpacing="-0.2px">
        {isMBI ? 'Medika Bina Investama' : 'Medika Akses Investama'}
      </text>
    </svg>
  );
}

const nameOf = (u) => u.name || 'NAMA KARYAWAN';
const deptOf = (u) => (u.dept || 'STAFF').trim().toUpperCase();
const company = (isMBI) => (isMBI ? 'MEDIKA BINA INVESTAMA' : 'MEDIKA AKSES INVESTAMA');

/** Bagian isi kartu yang sama untuk pratinjau & kartu individual. */
function CardBody({ user, qr }) {
  return (
    <div style={{ flex: 1, padding: '14px 16px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', boxSizing: 'border-box', background: '#ffffff', gap: 8 }}>
      <div style={{ width: 60, height: 60, borderRadius: 9999, backgroundColor: '#f0fdfa', border: '3px solid #0284c7', boxShadow: '0 4px 10px rgba(0,0,0,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0369a1', fontWeight: 900, fontSize: 24, lineHeight: 1, flexShrink: 0 }}>
        <span id="idcard-avatar-initial">{(user.name || 'U').charAt(0).toUpperCase()}</span>
      </div>
      <div style={{ width: '100%' }}>
        <h4 style={{ fontSize: 16, fontWeight: 900, color: '#0f172a', lineHeight: 1.25, margin: 0, wordBreak: 'break-word', textTransform: 'uppercase', letterSpacing: '0.02em' }}>{nameOf(user)}</h4>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, color: '#0284c7', backgroundColor: '#e0f2fe', border: '1px solid #bae6fd', borderRadius: 6, padding: '2px 10px', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'inline-block' }}>{deptOf(user)}</span>
          <span style={{ fontSize: 11.5, fontFamily: 'monospace', fontWeight: 800, color: '#334155', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: 6, padding: '2px 10px', lineHeight: 1.2, display: 'inline-block' }}>{user.nik || '-'}</span>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', width: '100%', margin: '2px 0' }}>
        <div style={{ flex: 1, height: 1, backgroundColor: '#e2e8f0' }} />
        <span style={{ fontSize: 8, fontWeight: 800, color: '#94a3b8', padding: '0 8px', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Barcode Absensi</span>
        <div style={{ flex: 1, height: 1, backgroundColor: '#e2e8f0' }} />
      </div>
      <div style={{ backgroundColor: '#f8fafc', borderRadius: 14, border: '1.5px solid #e2e8f0', padding: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', boxShadow: '0 2px 6px rgba(0,0,0,0.04)', flexShrink: 0 }}>
        <img src={qr || undefined} alt={`QR Code ${user.nik || ''}`} style={{ width: 145, height: 145, backgroundColor: '#ffffff', borderRadius: 6, padding: 3, objectFit: 'contain', display: 'block' }} />
        <span style={{ fontSize: 8.5, fontWeight: 700, color: '#64748b', marginTop: 4 }}>Scan saat Masuk &amp; Pulang</span>
      </div>
    </div>
  );
}

function CardHeader({ isMBI, warehouse, height, ids }) {
  return (
    <div id={ids ? 'idcard-header' : undefined} style={{ height, flexShrink: 0, padding: '8px 14px', backgroundColor: isMBI ? '#0369a1' : '#7c3aed', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxSizing: 'border-box' }}>
      <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <span id={ids ? 'idcard-header-sub' : undefined} style={{ fontSize: 7.5, fontWeight: 800, letterSpacing: '0.12em', color: isMBI ? '#bae6fd' : '#fbcfe8', display: 'block', lineHeight: 1, margin: '0 0 3px 0' }}>WORKFORCE MANAGEMENT</span>
        <div id={ids ? 'idcard-header-logo-container' : undefined} style={{ background: '#ffffff', borderRadius: 6, padding: '2.5px 8px', display: 'inline-flex', alignItems: 'center', boxShadow: '0 1px 3px rgba(0,0,0,0.12)' }}>
          <CompanyLogo warehouse={warehouse} height={20} />
        </div>
      </div>
      <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.25)', borderRadius: 8, padding: '4px 10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px solid rgba(255, 255, 255, 0.4)' }}>
        <span id={ids ? 'idcard-wh-badge' : undefined} style={{ fontSize: 11, fontWeight: 900, fontFamily: 'monospace', color: '#ffffff', lineHeight: 1 }}>{warehouse}</span>
      </div>
    </div>
  );
}

/** #printable-id-card — pratinjau di layar Kartu ID. */
export function IdCardPreview({ user }) {
  const qr = useQr(user.nik);
  const isMBI = user.warehouse === 'MBI';
  return (
    <div id="printable-id-card" style={{ width: 320, height: 510, minWidth: 320, minHeight: 510, maxWidth: 320, maxHeight: 510, boxSizing: 'border-box' }} className="bg-white rounded-3xl border-2 border-slate-900 shadow-xl overflow-hidden text-slate-900 select-none flex flex-col justify-between p-0 font-sans">
      <CardHeader isMBI={isMBI} warehouse={user.warehouse} height={64} ids />
      <CardBody user={user} qr={qr} />
      <div style={{ height: 28, flexShrink: 0, padding: '0 12px', textAlign: 'center', backgroundColor: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
        <p id="idcard-footer-text" style={{ fontSize: 8, fontWeight: 800, color: '#64748b', letterSpacing: '0.08em', margin: 0, lineHeight: 1, textTransform: 'uppercase' }}>OFFICIAL EMPLOYEE ID CARD • {company(isMBI)}</p>
      </div>
    </div>
  );
}

/** Kartu individual (modal Download Semua). */
export function IdCardExport({ user }) {
  const qr = useQr(user.nik);
  const isMBI = user.warehouse === 'MBI';
  return (
    <div className="cr80-card-export" style={{ width: 320, height: 510, minWidth: 320, minHeight: 510, maxWidth: 320, maxHeight: 510, boxSizing: 'border-box', border: '2px solid #0f172a', borderRadius: 18, overflow: 'hidden', background: '#ffffff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", position: 'relative', boxShadow: '0 6px 16px rgba(0,0,0,0.1)' }}>
      <CardHeader isMBI={isMBI} warehouse={user.warehouse} height={66} />
      <CardBody user={user} qr={qr} />
      <div style={{ height: 28, flexShrink: 0, padding: '0 12px', textAlign: 'center', backgroundColor: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
        <p style={{ fontSize: 8, fontWeight: 800, color: '#64748b', letterSpacing: '0.08em', margin: 0, lineHeight: 1, textTransform: 'uppercase' }}>Official Employee ID Card • {isMBI ? 'Medika Bina Investama' : 'Medika Akses Investama'}</p>
      </div>
    </div>
  );
}

const exact = { WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' };

/** Kartu cetak lembar A4 (9 per halaman). */
export function IdCardPrint({ user }) {
  const qr = useQr(user.nik);
  const isMBI = user.warehouse === 'MBI';
  return (
    <div className="cr80-print-card" style={{ width: '54mm', height: '85.6mm', maxWidth: '54mm', maxHeight: '85.6mm', boxSizing: 'border-box', border: '1px dashed #94a3b8', borderRadius: '3.5mm', overflow: 'hidden', background: '#ffffff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", position: 'relative', ...exact }}>
      <div style={{ height: '12mm', backgroundColor: isMBI ? '#0369a1' : '#7c3aed', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1.5mm 2.5mm', boxSizing: 'border-box', ...exact }}>
        <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <span style={{ fontSize: '4.5pt', fontWeight: 800, letterSpacing: '0.08em', color: isMBI ? '#bae6fd' : '#fbcfe8', display: 'block', lineHeight: 1, marginBottom: '0.8mm' }}>WORKFORCE MANAGEMENT</span>
          <div style={{ background: '#ffffff', borderRadius: '1mm', padding: '0.6mm 1.5mm', display: 'inline-flex', alignItems: 'center', boxShadow: '0 0.5px 1.5px rgba(0,0,0,0.12)', ...exact }}>
            <CompanyLogo warehouse={user.warehouse} height={12} />
          </div>
        </div>
        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.25)', borderRadius: '1.5mm', padding: '0.8mm 2mm', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...exact }}>
          <span style={{ fontSize: '6.5pt', fontWeight: 900, fontFamily: 'monospace', color: '#ffffff', lineHeight: 1 }}>{user.warehouse}</span>
        </div>
      </div>
      <div style={{ flex: 1, padding: '1.5mm 2.5mm', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-evenly', textAlign: 'center', boxSizing: 'border-box' }}>
        <div style={{ width: '7mm', height: '7mm', borderRadius: 9999, backgroundColor: '#f1f5f9', border: '0.3mm solid #cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#334155', fontWeight: 900, fontSize: '7.5pt', lineHeight: 1, ...exact }}>
          {(user.name || 'U').charAt(0).toUpperCase()}
        </div>
        <div style={{ width: '100%' }}>
          <div style={{ fontSize: '7.5pt', fontWeight: 900, color: '#0f172a', lineHeight: 1.2, textTransform: 'uppercase' }}>{nameOf(user)}</div>
          <div style={{ marginTop: '0.4mm' }}>
            <span style={{ fontSize: '5.5pt', fontWeight: 800, color: '#0284c7', backgroundColor: '#e0f2fe', borderRadius: '1mm', padding: '0.4mm 1.8mm', textTransform: 'uppercase', display: 'inline-block', ...exact }}>{deptOf(user)}</span>
          </div>
          <div style={{ marginTop: '0.6mm' }}>
            <span style={{ fontSize: '6.5pt', fontFamily: 'monospace', fontWeight: 900, color: '#0f172a', backgroundColor: '#f8fafc', border: '0.3mm solid #cbd5e1', borderRadius: 9999, padding: '0.4mm 2.2mm', display: 'inline-block', ...exact }}>{user.nik}</span>
          </div>
        </div>
        <div style={{ padding: '1mm', backgroundColor: '#ffffff', borderRadius: '2mm', border: '0.3mm solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img src={qr || undefined} alt={`QR Code ${user.nik}`} style={{ width: '25mm', height: '25mm', maxWidth: '25mm', maxHeight: '25mm', backgroundColor: '#ffffff', objectFit: 'contain', display: 'block' }} />
        </div>
      </div>
      <div style={{ height: '4.5mm', textAlign: 'center', backgroundColor: '#f8fafc', borderTop: '0.3mm solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', ...exact }}>
        <span style={{ fontSize: '4.5pt', fontWeight: 800, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>Official Employee ID Card • {isMBI ? 'Medika Bina Investama' : 'Medika Akses Investama'}</span>
      </div>
    </div>
  );
}
