// Logo gudang — port getMBIIconHTML() / getMAIIconHTML() dari legacy/index.html (SVG sama persis).

export function MbiIcon({ size = 46 }) {
  return (
    <svg viewBox="0 0 200 200" style={{ width: size, height: size, display: 'block' }} fill="none" aria-hidden="true">
      <circle cx="100" cy="38" r="28" fill="#F7B200" />
      <rect x="97" y="47" width="62" height="134" rx="31" fill="#24D3E3" transform="rotate(45 128 114)" />
      <rect x="41" y="47" width="62" height="134" rx="31" fill="#EE1D78" transform="rotate(-45 72 114)" />
    </svg>
  );
}

export function MaiIcon({ size = 46 }) {
  return (
    <svg viewBox="0 0 100 100" style={{ width: size, height: size, display: 'block' }} fill="none" aria-hidden="true">
      <rect x="8" y="36" width="56" height="28" rx="14" fill="#FDB913" />
      <rect x="36" y="36" width="28" height="56" rx="14" fill="#FDB913" />
      <path d="M 36,22 A 14,14 0 0,1 64,22 L 64,36 L 78,36 A 14,14 0 0,1 78,64 L 50,64 A 14,14 0 0,1 36,50 Z" fill="#E30638" />
    </svg>
  );
}

export function WarehouseLogo({ warehouse, size }) {
  return warehouse === 'MAI' ? <MaiIcon size={size} /> : <MbiIcon size={size} />;
}

