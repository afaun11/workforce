// Kotak peringatan layar login (#auth-alert). Kelas & susunan teks sama dengan aplikasi lama:
// baris utama tebal + baris keterangan kecil.

const TONES = {
  rose: 'mx-6 mt-4 p-3.5 rounded-2xl text-xs bg-rose-50 text-rose-800 border border-rose-200 font-semibold text-center',
  amber: 'mx-6 mt-4 p-3.5 rounded-2xl text-xs bg-amber-50 text-amber-900 border border-amber-300 font-semibold text-center',
};

/** Pisahkan pesan server menjadi kalimat utama + keterangan (kalimat sisanya). */
function splitMessage(text) {
  const s = String(text ?? '').trim();
  const idx = s.search(/[.!?]\s/);
  if (idx < 0) return [s, ''];
  return [s.slice(0, idx + 1), s.slice(idx + 2)];
}

export default function AuthAlert({ alert }) {
  if (!alert?.text) return <div id="auth-alert" className="hidden" />;
  const [main, sub] = splitMessage(alert.text);
  return (
    <div id="auth-alert" role="alert" className={TONES[alert.tone] ?? TONES.rose}>
      <span>{main}</span>
      {sub && (
        <>
          <br />
          <span className="text-[11px] font-normal text-slate-600">{sub}</span>
        </>
      )}
    </div>
  );
}
