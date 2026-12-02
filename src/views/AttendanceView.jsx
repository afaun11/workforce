// Layar Absensi Barcode — markup & kelas dari legacy/index.html (#view-attendance, baris 1722-1934).
// Perilaku: startScanner()/stopScanner() (html5-qrcode, QR), processScannedText() (anti scan ganda),
// mode PDA/Barcode Gun (deteksi alat fisik vs ketik manual, auto-submit), setAttendanceType(), switchScanMethod(),
// renderScannerTodayRecords(). Keputusan presensi (cocok kartu, GPS, sesi, terlambat) dibuat SERVER.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { api } from '../lib/api.js';
import { clearGpsCache, currentGps, preloadGps, setGpsTarget } from '../lib/gps.js';
import { enableContinuousFocus, focusAt, tapToFramePoint, videoTrack } from '../lib/cameraFocus.js';
import { installAudioUnlock, loadCustomSounds, playAttendanceSound, unlockAudio } from '../lib/sound.js';
import AttendanceToast from '../components/attendance/AttendanceToast.jsx';
import EarlyCheckoutModal from '../components/attendance/EarlyCheckoutModal.jsx';

// Kelas dari switchScanMethod() / setAttendanceType() (keduanya dipanggil saat layar dibuka di aplikasi lama)
const TAB_ON = 'px-4 py-2 rounded-lg text-xs font-black bg-white text-slate-900 shadow-xs transition flex items-center gap-1.5';
const TAB_OFF = 'px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition flex items-center gap-1.5';
const IN_ON = 'py-3 sm:py-2.5 rounded-2xl font-black text-xs sm:text-xs bg-emerald-600 text-white shadow-md shadow-emerald-600/30 transition flex items-center justify-center gap-1.5 ring-2 ring-emerald-500/50';
const OUT_ON = 'py-3 sm:py-2.5 rounded-2xl font-black text-xs sm:text-xs bg-rose-600 text-white shadow-md shadow-rose-600/30 transition flex items-center justify-center gap-1.5 ring-2 ring-rose-500/50';
const TYPE_OFF = 'py-3 sm:py-2.5 rounded-2xl font-bold text-xs sm:text-xs bg-slate-100 text-slate-600 hover:bg-slate-200 transition flex items-center justify-center gap-1.5';
// Kotak target kamera: resetVerificationState() (siap) / sukses
const BOX_IDLE = 'w-48 h-48 border-2 border-slate-400 border-dashed rounded-2xl animate-pulse flex items-center justify-center';
const TAG_IDLE = 'text-[10px] text-slate-300 bg-slate-900/90 px-2 py-0.5 rounded font-mono font-bold';
const BOX_OK = 'w-[270px] h-48 sm:w-[310px] sm:h-52 border-4 border-emerald-400 bg-emerald-500/20 rounded-3xl flex items-center justify-center transition-all duration-200 shadow-lg shadow-emerald-500/30';
const TAG_OK = 'text-[11px] text-white bg-emerald-600 px-3 py-1 rounded-lg font-mono font-extrabold tracking-wider shadow-md';

const wibClock = () => `${new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour12: false })} WIB`;
const fmtTime = (iso) => (iso ? `${new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour12: false })} WIB` : '-');
const fmtDate = (d) => (d && d.includes('-') ? d.split('-').reverse().join('/') : d || '-');

function isMobileDevice() {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (/android|iphone|ipad|ipod|blackberry|iemobile|opera mini|mobile/i.test(ua)) return true;
  if (navigator.userAgentData?.mobile) return true;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return touch && Math.min(window.screen.width, window.screen.height) <= 850;
}

// isLikelyBarcodePattern() — pola kartu resmi
const isLikelyBarcode = (v) => {
  const t = String(v || '').trim();
  if (t.length < 4) return false;
  return /^(MBI|MAI)\d{2}-\d{3,4}$/i.test(t) || t.includes('|') || /^(ADM|SPV)\d+/i.test(t) || /^ADM-MAI$/i.test(t) || /^ABSEN-/i.test(t);
};

// Mode PDA / Barcode Gun: kolom TIDAK PERNAH menerima karakter. Setiap tombol dicegat (keydown/beforeinput) dan
// dikumpulkan di memori; hanya rentetan cepat khas alat scanner (PDA Seuic/Urovo/Zebra, barcode gun USB/Bluetooth:
// < ~30 ms per huruf, atau satu string sekaligus pada mode "isi langsung") yang dikirim. Ketikan jari tidak tampil.
const MANUAL_GAP_MS = 80; // jeda antar-huruf lebih lama dari ini = ketikan jari -> buffer dibuang
const SCANNER_AVG_MS = 50; // rata-rata jeda satu kode dari alat scanner
const GUN_MIN_LEN = 4;
const GUN_MSG_TYPE = 'Ketik manual tidak diizinkan. Gunakan alat scanner PDA / Barcode Gun.';
const GUN_MSG_PASTE = 'Tempel teks tidak diizinkan. Gunakan alat scanner PDA / Barcode Gun.';

export default function AttendanceView({ session }) {
  const warehouse = session.warehouse;
  const [clock, setClock] = useState(wibClock);
  const [config, setConfig] = useState({ radius: 30, gpsRequired: { camera: true, gun: true } });
  const [method, setMethod] = useState('camera');
  const [type, setType] = useState('check_in');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [camMsg, setCamMsg] = useState('');
  const [boxOk, setBoxOk] = useState(false);
  const [focusRing, setFocusRing] = useState(null); // { x, y, ok, seq } — tanda titik ketuk-untuk-fokus
  const focusTimerRef = useRef(null);
  const [lastScan, setLastScan] = useState(null); // { name, nikDept, type, time }
  const [toast, setToast] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [records, setRecords] = useState(null);
  const [limit, setLimit] = useState(30);
  const [early, setEarly] = useState(null); // data konfirmasi pulang cepat (< 4 jam) dari server
  const earlyOpenRef = useRef(false); // false, atau fungsi resolve selama modal terbuka

  const scannerRef = useRef(null);
  const processingRef = useRef(false);
  const lastCodeRef = useRef({ code: '', time: 0 });
  const typeRef = useRef(type);
  const gunInputRef = useRef(null);
  const gunBufRef = useRef({ text: '', first: 0, last: 0, batch: false });
  const gunTimerRef = useRef(null);
  const gunBusyRef = useRef(false);
  const gunLastRef = useRef({ code: '', time: 0 });
  const gunWarnTimerRef = useRef(null);
  const [gunWarn, setGunWarn] = useState('');
  const resetTimerRef = useRef(null);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    typeRef.current = type;
  }, [type]);

  const idleMsg = `Arahkan kamera ke Barcode ID Card (Radius GPS: ${config.radius}m)`;

  // Jam digital & konfigurasi gudang
  useEffect(() => {
    const t = setInterval(() => setClock(wibClock()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    api('/api/attendance/scan-config', { signal: ctrl.signal })
      .then((c) => {
        setConfig(c);
        setGpsTarget({ lat: c.lat, lng: c.lng, allowed: c.allowed });
        preloadGps();
      })
      .catch(() => {});
    const release = installAudioUnlock();
    loadCustomSounds(); // suara kustom Admin (Pengaturan Suara), bila ada
    return () => {
      ctrl.abort();
      release();
    };
  }, [warehouse]);

  // Muat riwayat hari ini saat panel dibuka / setelah scan sukses / tombol "Segarkan Data"
  const loadRecords = useCallback(() => setRefreshTick((n) => n + 1), []);
  useEffect(() => {
    if (!historyOpen) return undefined;
    const ctrl = new AbortController();
    api('/api/attendance/today', { signal: ctrl.signal })
      .then((d) => setRecords(d.records))
      .catch((err) => {
        if (err?.name !== 'AbortError') setRecords((r) => r ?? []);
      });
    return () => ctrl.abort();
  }, [historyOpen, refreshTick, warehouse]);

  // ---- Proses satu scan (kamera atau PDA) ----
  const askEarlyCheckout = useCallback((info) => new Promise((resolve) => {
    earlyOpenRef.current = resolve;
    setEarly(info);
  }), []);
  const onEarlyResult = useCallback((accepted) => {
    const resolve = earlyOpenRef.current;
    earlyOpenRef.current = false;
    setEarly(null);
    if (typeof resolve === 'function') resolve(accepted);
    if (method === 'gun') {
      setTimeout(() => {
        const el = gunInputRef.current;
        if (el) {
          el.value = '';
          el.focus();
        }
      }, 200);
    }
  }, [method]);

  const submitScan = useCallback(async (code, scanMethod, hardware) => {
    // Semua scan wajib dalam radius gudang (owner 2 Des 2026) — server yang memutuskan, HP hanya mengirim posisi.
    const needGps = config.gpsRequired?.[scanMethod] !== false;
    if (scanMethod === 'camera') setCamMsg(needGps ? `Memverifikasi radius GPS HP (maksimal ${config.radius}m)...` : 'Memproses absensi...');
    let gps = null;
    if (needGps) {
      const fix = await currentGps();
      gps = fix.error ? { error: fix.error } : { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy };
    }
    const body = { code, type: typeRef.current, method: scanMethod, gps, hardware };
    const send = async (extra) => {
      try {
        return (await api('/api/attendance/scan', { method: 'POST', body: { ...body, ...extra } })).result;
      } catch (err) {
        return { kind: 'error', title: 'Gagal Menyimpan Presensi', subtitle: err.message, name: '-', nik: '-', dept: '-', warehouse, time: wibClock(), statusText: 'Gagal', voice: 'silakan coba lagi' };
      }
    };
    let res = await send();
    if (res.kind === 'confirm') {
      playAttendanceSound(false, res.voice);
      const accepted = await askEarlyCheckout(res);
      if (!accepted) {
        res = {
          kind: 'warning', title: 'Absen Pulang Dibatalkan', subtitle: `${res.name} tetap berstatus Sedang Shift (Masuk ${res.inTimeStr}).`,
          name: res.name, nik: res.nik, dept: res.dept, warehouse: res.warehouse, time: res.inTimeStr, statusText: 'Tetap Shift',
        };
        setToast({ ...res, seq: Date.now() });
        if (scanMethod === 'camera') setCamMsg('');
        return { wait: 1200, res };
      }
      res = await send({ confirmEarly: true });
    }
    if (res.gpsFailed) clearGpsCache();
    setToast({ ...res, seq: Date.now() });
    playAttendanceSound(res.kind === 'success', res.voice);
    if (res.kind === 'success') {
      setLastScan({
        name: res.name,
        nikDept: `${res.nik} • ${String(res.dept || 'STAFF').toUpperCase()}`,
        type: res.type,
        time: res.time,
      });
      if (scanMethod === 'camera') {
        setBoxOk(true);
        setCamMsg(`✅ Presensi ${res.type === 'check_in' ? 'Masuk' : 'Pulang'} Sukses: ${res.name} (${res.time})`);
      }
      if (historyOpen) loadRecords();
      return { wait: 1200, res };
    }
    if (scanMethod === 'camera' && res.gpsFailed) setCamMsg(res.title === 'Di Luar Jangkauan' ? `Di luar jangkauan (radius ${config.radius} m) — absen tidak tersimpan.` : 'GPS tidak terbaca — aktifkan lokasi HP.');
    return { wait: res.kind === 'warning' ? 2000 : 2500, res };
  }, [config, warehouse, historyOpen, loadRecords, askEarlyCheckout]);

  // processScannedText(): anti scan ganda kamera
  const onCameraDecode = useCallback(async (decoded) => {
    const code = String(decoded || '').trim();
    if (!code || processingRef.current || earlyOpenRef.current) return;
    const now = Date.now();
    const last = lastCodeRef.current;
    if (code === last.code && now - last.time < 2500) return;
    if (now - last.time < 150) return;
    processingRef.current = true;
    lastCodeRef.current = { code, time: now };
    const { wait } = await submitScan(code, 'camera', true);
    clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      setBoxOk(false);
      setCamMsg('');
      processingRef.current = false;
    }, wait);
  }, [submitScan]);
  const decodeRef = useRef(onCameraDecode);
  useEffect(() => {
    decodeRef.current = onCameraDecode;
  }, [onCameraDecode]);

  // ---- Kamera (html5-qrcode) ----
  const stopScanner = useCallback(async () => {
    const s = scannerRef.current;
    scannerRef.current = null;
    if (s) {
      try { await s.stop(); } catch { /* sudah berhenti */ }
      try { s.clear(); } catch { /* elemen sudah hilang */ }
    }
    document.querySelectorAll('#qr-reader video').forEach((v) => {
      v.srcObject?.getTracks?.().forEach((t) => t.stop());
      v.srcObject = null;
    });
  }, []);

  useEffect(() => {
    if (!cameraOpen) return undefined;
    let cancelled = false;
    (async () => {
      setCamMsg('Menghubungkan ke kamera...');
      if (window.isSecureContext === false && !['localhost', '127.0.0.1'].includes(location.hostname)) {
        setCamMsg('Akses Kamera Diblokir Browser: Website harus dibuka via HTTPS (https://...) agar kamera HP dapat aktif.');
        window.alert('Akses Kamera Diblokir Browser:\n\nBrowser HP memblokir akses kamera jika website tidak dibuka dengan HTTPS.\nPastikan Anda membuka website dengan alamat berawalan https://');
        return;
      }
      const mobile = isMobileDevice();
      const scanner = new Html5Qrcode('qr-reader', { verbose: false, formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], experimentalFeatures: { useBarCodeDetectorIfSupported: false } });
      scannerRef.current = scanner;
      const cfg = {
        fps: 15,
        qrbox: (w, h) => {
          const min = Math.min(w, h);
          if (min <= 0) return { width: 250, height: 250 };
          const dim = Math.max(180, Math.min(Math.floor(min * 0.78), min - 10));
          return { width: dim, height: dim };
        },
        disableFlip: !mobile,
      };
      const onDecode = (text) => decodeRef.current(text);
      const attempts = [
        () => scanner.start(mobile ? { facingMode: 'environment' } : { facingMode: 'user' }, cfg, onDecode, () => {}),
        async () => {
          const devs = await Html5Qrcode.getCameras();
          if (!devs?.length) throw new Error('Kamera tidak ditemukan');
          const back = mobile ? devs.find((d) => !/front|depan|selfie|face|user/i.test(d.label || '')) || devs[devs.length - 1] : devs[0];
          return scanner.start(back.id, cfg, onDecode, () => {});
        },
        () => scanner.start({}, cfg, onDecode, () => {}),
      ];
      let started = false;
      for (const attempt of attempts) {
        if (cancelled) return;
        try {
          await attempt();
          started = true;
          break;
        } catch {
          // coba cara berikutnya
        }
      }
      if (cancelled) {
        stopScanner();
        return;
      }
      if (!started) {
        const msg = 'Akses kamera tidak dapat diaktifkan. Pastikan izin kamera sudah diaktifkan di setelan browser.';
        setCamMsg(`Kamera belum dapat diakses: ${msg}`);
        window.alert(`Kamera belum dapat dibuka:\n${msg}\n\nLangkah mudah:\n1. Pastikan izin kamera sudah di-Izinkan (Allow) di browser Anda.\n2. Pastikan kamera tidak sedang dipakai aplikasi lain (Zoom, Google Meet, atau Kamera bawaan).\n3. Buka halaman ini menggunakan protokol HTTPS (https://...).`);
        return;
      }
      const vid = document.querySelector('#qr-reader video');
      if (vid) {
        vid.setAttribute('playsinline', 'true');
        vid.muted = true;
        Object.assign(vid.style, { width: '100%', height: '100%', objectFit: 'cover' });
        enableContinuousFocus(videoTrack(vid));
      }
      setCamMsg('Kamera Aktif • Arahkan ke Barcode / QR ID Card Karyawan');
      setTimeout(preloadGps, 1200);
    })();
    return () => {
      cancelled = true;
      stopScanner();
    };
  }, [cameraOpen, stopScanner]);

  useEffect(() => () => {
    clearTimeout(resetTimerRef.current);
    clearTimeout(focusTimerRef.current);
  }, []);

  // Ketuk gambar kamera = fokus manual ke titik itu (Chrome/Android; Safari iOS tetap fokus otomatis)
  const onTapFocus = async (e) => {
    const vid = document.querySelector('#qr-reader video');
    if (!vid || !vid.srcObject) return;
    const box = e.currentTarget.getBoundingClientRect();
    const ring = { x: e.clientX - box.left, y: e.clientY - box.top, ok: null, seq: Date.now() };
    setFocusRing(ring);
    clearTimeout(focusTimerRef.current);
    const ok = await focusAt(videoTrack(vid), tapToFramePoint(vid, e.clientX, e.clientY));
    setFocusRing((cur) => (cur?.seq === ring.seq ? { ...cur, ok } : cur));
    focusTimerRef.current = setTimeout(() => setFocusRing((cur) => (cur?.seq === ring.seq ? null : cur)), 1200);
  };

  // ---- Mode PDA / Barcode Gun ----
  const resetGunTracker = () => {
    gunBufRef.current = { text: '', first: 0, last: 0, batch: false };
    clearTimeout(gunTimerRef.current);
  };
  const warnGun = (msg = GUN_MSG_TYPE) => {
    setGunWarn(msg);
    clearTimeout(gunWarnTimerRef.current);
    gunWarnTimerRef.current = setTimeout(() => setGunWarn(''), 2500);
  };

  const submitGun = async (value) => {
    const now = performance.now();
    if (value === gunLastRef.current.code && now - gunLastRef.current.time < 1500) return;
    gunBusyRef.current = true;
    unlockAudio();
    gunLastRef.current = { code: value, time: now };
    const { res } = await submitScan(value, 'gun', true);
    // Jeda kunci input sama dengan aplikasi lama: 800 ms setelah gagal GPS, 40 ms normal
    const hold = res.gpsFailed ? 800 : 40;
    setTimeout(() => {
      gunBusyRef.current = false;
      gunInputRef.current?.focus();
    }, hold);
  };

  // Akhir satu rentetan (Enter dari alat, atau jeda singkat): kirim bila pola alat scanner, selain itu buang diam-diam.
  const finishGun = () => {
    clearTimeout(gunTimerRef.current);
    if (gunBusyRef.current) {
      if (gunBufRef.current.text) gunTimerRef.current = setTimeout(finishGun, 100);
      return;
    }
    const { text, first, last, batch } = gunBufRef.current;
    resetGunTracker();
    const value = text.trim();
    if (!value) return;
    const avg = value.length > 1 ? (last - first) / (value.length - 1) : 0;
    if (value.length < GUN_MIN_LEN || (!batch && avg > SCANNER_AVG_MS)) {
      warnGun();
      return;
    }
    submitGun(value);
  };

  // ts = event.timeStamp (saat tombol benar-benar diterima browser), tidak terpengaruh render yang lambat
  const feedGun = (chars, ts) => {
    if (earlyOpenRef.current || !chars) return;
    unlockAudio();
    const t = ts || performance.now();
    const buf = gunBufRef.current;
    // Huruf berikutnya datang dengan ritme jari -> buang yang sudah terkumpul
    if (buf.text && t - buf.last > MANUAL_GAP_MS) {
      buf.text = '';
      buf.batch = false;
    }
    if (!buf.text) buf.first = t;
    buf.text += chars;
    buf.last = t;
    if (chars.length >= 3) buf.batch = true;
    clearTimeout(gunTimerRef.current);
    const value = buf.text.trim();
    const delay = buf.batch ? 25 : isLikelyBarcode(value) && value.length >= 7 ? 20 : 120;
    gunTimerRef.current = setTimeout(finishGun, delay);
  };

  const onGunKeyDown = (e) => {
    if (e.key === 'Tab' || e.key === 'Escape') return;
    // Android keyboard layar / IME (key "Unidentified", keyCode 229) -> ditangani di beforeinput
    if (e.key === 'Unidentified' || e.key === 'Process' || e.keyCode === 229) return;
    e.preventDefault();
    if (earlyOpenRef.current) return;
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (e.key === 'v' || e.key === 'V') warnGun(GUN_MSG_PASTE);
      return;
    }
    if (e.key === 'Enter') finishGun();
    else if (e.key.length === 1) feedGun(e.key, e.timeStamp);
  };

  // beforeinput/input native: cegah SEMUA penyisipan teks ke kolom (mode PDA "isi langsung", keyboard layar, tempel).
  // Lewat ref supaya listener selalu memakai fungsi render terbaru (config/sesi terkini).
  const gunFnRef = useRef(null);
  useEffect(() => {
    gunFnRef.current = { feedGun, finishGun, warnGun };
  });
  useEffect(() => {
    if (method !== 'gun') return undefined;
    const el = gunInputRef.current;
    if (!el) return undefined;
    const onBeforeInput = (e) => {
      e.preventDefault();
      const it = e.inputType || '';
      if (/^insertFrom(Paste|Drop|Yank)/.test(it)) gunFnRef.current.warnGun(GUN_MSG_PASTE);
      else if (it === 'insertLineBreak' || it === 'insertParagraph') gunFnRef.current.finishGun();
      else if (/^insert(Text|ReplacementText|CompositionText)$/.test(it)) gunFnRef.current.feedGun(e.data || '', e.timeStamp);
    };
    // Jaring pengaman (komposisi IME tidak bisa dibatalkan): kolom selalu dikosongkan lagi
    const onInput = () => {
      if (el.value) el.value = '';
    };
    const block = (e) => {
      e.preventDefault();
      if (e.type === 'paste' || e.type === 'drop') gunFnRef.current.warnGun(GUN_MSG_PASTE);
    };
    el.addEventListener('beforeinput', onBeforeInput);
    el.addEventListener('input', onInput);
    for (const t of ['paste', 'drop', 'cut', 'contextmenu']) el.addEventListener(t, block);
    return () => {
      el.removeEventListener('beforeinput', onBeforeInput);
      el.removeEventListener('input', onInput);
      for (const t of ['paste', 'drop', 'cut', 'contextmenu']) el.removeEventListener(t, block);
    };
  }, [method]);

  const switchMethod = (m) => {
    setMethod(m);
    if (m === 'gun') {
      setCameraOpen(false);
      resetGunTracker();
      unlockAudio();
      preloadGps();
      setTimeout(() => {
        const el = gunInputRef.current;
        if (el) {
          el.value = '';
          el.focus();
        }
      }, 120);
    }
  };
  const chooseType = (t) => {
    setType(t);
    unlockAudio();
    if (method === 'gun') gunInputRef.current?.focus();
  };

  // ---- Riwayat hari ini ----
  const shown = (records ?? []).slice(0, limit);
  const closeToast = useCallback(() => setToast(null), []);

  return (
    <div id="view-attendance" className="view-panel space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight">
            Absensi Barcode Kamera (<span id="att-wh-label" className="text-slate-900 font-black">Gudang {warehouse}</span>)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Langsung scan Barcode ID Card Karyawan (Wajib aktifkan GPS &amp; berada di radius <span id="att-sub-radius-label" className="font-bold text-slate-700">{config.radius}m</span> lokasi gudang)
          </p>
        </div>
        <div className="px-4 py-2 sm:px-5 sm:py-2.5 bg-slate-900 border border-slate-800 text-white rounded-2xl shadow-sm flex items-center gap-2.5 shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <span id="live-clock" className="text-base sm:text-lg font-mono font-black text-emerald-400 tracking-wider">{clock}</span>
        </div>
      </div>

      {/* Mode & Attendance Action Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-700">Metode Pemindaian:</span>
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200" role="tablist">
              <button type="button" id="tab-scan-camera" role="tab" aria-selected={method === 'camera'} onClick={() => switchMethod('camera')} className={method === 'camera' ? TAB_ON : TAB_OFF}>
                <span>Kamera HP</span>
              </button>
              <button type="button" id="tab-scan-gun" role="tab" aria-selected={method === 'gun'} onClick={() => switchMethod('gun')} className={method === 'gun' ? TAB_ON : TAB_OFF}>
                <span>Scanner External (PDA / Barcode Gun)</span>
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700 hidden md:inline">Jenis Presensi:</span>
            <div className="grid grid-cols-2 gap-2 w-full sm:w-auto min-w-[240px]">
              <button type="button" id="btn-type-in" aria-pressed={type === 'check_in'} onClick={() => chooseType('check_in')} className={type === 'check_in' ? IN_ON : TYPE_OFF}>
                <span>Absen Masuk</span>
              </button>
              <button type="button" id="btn-type-out" aria-pressed={type === 'check_out'} onClick={() => chooseType('check_out')} className={type === 'check_out' ? OUT_ON : TYPE_OFF}>
                <span>Absen Keluar</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Scanner Column */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 flex flex-col items-center justify-center shadow-xs min-h-[380px]">
        {method === 'camera' && (
          <div id="mode-camera-container" className="w-full">
            {!cameraOpen ? (
              <div id="camera-standby-wrapper" className="w-full flex flex-col items-center justify-center text-center p-4 space-y-4">
                {/* Legacy: kartu ini selalu ada (class "hidden") dan tetap dihitung space-y-4 -> judul dapat margin 16px */}
                {!lastScan && <div className="hidden" aria-hidden="true" />}
                {lastScan && (
                  <div id="last-scan-success-card" className="w-full max-w-sm p-4 bg-emerald-50 border-2 border-emerald-500 rounded-2xl text-left space-y-2 shadow-xs animate-pulse">
                    <div className="flex items-center justify-between pb-1.5 border-b border-emerald-200">
                      <span className="text-xs font-black text-emerald-950">ABSEN BERHASIL TERCATAT</span>
                      <span id="last-scan-type-badge" className={lastScan.type === 'check_in' ? 'px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-200 text-emerald-900 uppercase' : 'px-2 py-0.5 rounded text-[10px] font-bold bg-rose-200 text-rose-900 uppercase'}>
                        {lastScan.type === 'check_in' ? 'ABSEN MASUK' : 'ABSEN PULANG'}
                      </span>
                    </div>
                    <div className="space-y-0.5 text-xs">
                      <p className="text-slate-500 text-[10px] font-semibold">Nama Karyawan:</p>
                      <p id="last-scan-name" className="font-extrabold text-sm text-slate-900 leading-tight">{lastScan.name}</p>
                      <p id="last-scan-nik-dept" className="font-mono text-[11px] text-slate-600">{lastScan.nikDept}</p>
                    </div>
                    <div className="pt-1.5 border-t border-emerald-200 flex items-center justify-between text-xs">
                      <span className="text-slate-500 text-[11px]">Waktu Tercatat:</span>
                      <span id="last-scan-time" className="font-mono font-bold text-slate-800">{lastScan.time}</span>
                    </div>
                  </div>
                )}
                <div>
                  <h3 id="standby-title" className="font-extrabold text-base text-slate-900">
                    {lastScan ? (lastScan.type === 'check_in' ? 'Absen Masuk Berhasil Dicatat!' : 'Absen Pulang Berhasil Dicatat!') : 'Kamera Scanner Tertutup'}
                  </h3>
                  <p id="standby-subtitle" className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    {lastScan ? `Presensi ${lastScan.name} (${lastScan.nikDept.split(' • ')[0]}) sukses tersimpan ke sistem.` : 'Kamera tertutup untuk mencegah barcode ter-scan ganda. Tekan tombol di bawah untuk membuka kamera scanner.'}
                  </p>
                </div>
                <div className="pt-2 w-full max-w-xs mx-auto">
                  <button type="button" onClick={() => { unlockAudio(); setCameraOpen(true); }} className="w-full py-3.5 px-6 bg-slate-900 hover:bg-slate-800 active:scale-[0.98] text-white font-black text-xs rounded-2xl transition shadow-xs flex items-center justify-center">
                    <span id="btn-open-cam-text">Buka Kamera untuk Absen</span>
                  </button>
                </div>
              </div>
            ) : (
              <div id="camera-video-wrapper" className="w-full flex flex-col items-center justify-center space-y-3">
                <div id="scanner-instruction" className="w-full p-3 rounded-2xl bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold text-center flex items-center justify-center" aria-live="polite">
                  <span id="cam-status-msg" className={boxOk ? 'text-emerald-700 font-extrabold' : undefined}>{camMsg || idleMsg}</span>
                </div>
                <div onPointerUp={onTapFocus} className="relative w-full max-w-[320px] sm:max-w-sm aspect-square bg-slate-950 rounded-3xl overflow-hidden shadow-inner flex items-center justify-center border-4 border-slate-700 cursor-crosshair touch-manipulation select-none">
                  <div id="qr-reader" className="w-full h-full" style={{ minHeight: 280 }} />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div id="scanner-box-border" className={boxOk ? BOX_OK : BOX_IDLE}>
                      <span id="scanner-box-tag" className={boxOk ? TAG_OK : TAG_IDLE}>{boxOk ? 'BERHASIL TERCATAT!' : `SCAN ID CARD • ${config.radius}M`}</span>
                    </div>
                  </div>
                  {focusRing && (
                    <div key={focusRing.seq} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1" style={{ left: focusRing.x, top: focusRing.y }}>
                      <span className={`block w-16 h-16 rounded-2xl border-2 ${focusRing.ok === false ? 'border-slate-300/80' : 'border-amber-300 animate-pulse'} shadow-[0_0_0_1px_rgba(0,0,0,0.35)]`} />
                      <span className="text-[10px] font-bold text-white bg-slate-900/80 px-2 py-0.5 rounded whitespace-nowrap">
                        {focusRing.ok === null ? 'Memfokuskan...' : focusRing.ok ? 'Fokus' : 'Fokus otomatis'}
                      </span>
                    </div>
                  )}
                  <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] font-bold text-white/90 bg-slate-900/70 px-2 py-0.5 rounded whitespace-nowrap">
                    Ketuk gambar untuk fokus
                  </span>
                </div>
                <div className="pt-2 flex items-center justify-center">
                  <button type="button" onClick={() => setCameraOpen(false)} className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition flex items-center justify-center shadow-2xs">
                    <span>Tutup Kamera</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {method === 'gun' && (
          <div id="mode-gun-container" className="w-full flex flex-col items-center justify-center text-center p-4 space-y-4">
            {lastScan && (
              <div id="last-gun-success-card" className="w-full max-w-sm p-4 bg-sky-50 border-2 border-sky-500 rounded-2xl text-left space-y-2 shadow-xs animate-pulse">
                <div className="flex items-center justify-between pb-1.5 border-b border-sky-200">
                  <span className="text-xs font-black text-sky-950">ABSEN EXTERNAL TERCATAT</span>
                  <span id="last-gun-type-badge" className={lastScan.type === 'check_in' ? 'px-2 py-0.5 rounded text-[10px] font-bold bg-sky-200 text-sky-900 uppercase' : 'px-2 py-0.5 rounded text-[10px] font-bold bg-rose-200 text-rose-900 uppercase'}>
                    {lastScan.type === 'check_in' ? 'ABSEN MASUK' : 'ABSEN PULANG'}
                  </span>
                </div>
                <div className="space-y-0.5 text-xs">
                  <p className="text-slate-500 text-[10px] font-semibold">Nama Karyawan:</p>
                  <p id="last-gun-name" className="font-extrabold text-sm text-slate-900 leading-tight">{lastScan.name}</p>
                  <p id="last-gun-nik-dept" className="font-mono text-[11px] text-slate-600">{lastScan.nikDept}</p>
                </div>
                <div className="pt-1.5 border-t border-sky-200 flex items-center justify-between text-xs">
                  <span className="text-slate-500 text-[11px]">Waktu Tercatat:</span>
                  <span id="last-gun-time" className="font-mono font-bold text-slate-800">{lastScan.time}</span>
                </div>
              </div>
            )}
            <div className="space-y-1">
              <h3 className="font-extrabold text-base text-slate-900 tracking-tight">Scanner Barcode External</h3>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">Arahkan pemindai ke Barcode ID Card. Presensi otomatis tercatat secara instan.</p>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); finishGun(); }} className="w-full max-w-sm space-y-3 pt-1">
              <div className="relative group">
                <input
                  ref={gunInputRef}
                  type="text"
                  id="external-barcode-input"
                  aria-label="Input barcode dari alat scanner"
                  onKeyDown={onGunKeyDown}
                  onFocus={resetGunTracker}
                  inputMode="none"
                  autoCorrect="off"
                  autoCapitalize="off"
                  placeholder="Menunggu scan barcode..."
                  className="w-full px-4 py-3.5 bg-slate-900 text-slate-100 font-mono font-bold text-center rounded-2xl border-2 border-slate-400 focus:border-slate-700 focus:outline-none focus:ring-4 focus:ring-slate-300/20 text-sm tracking-widest placeholder:text-slate-500 shadow-inner transition-all"
                  autoComplete="off"
                  spellCheck="false"
                  autoFocus
                />
              </div>
              <div className="flex items-center justify-center gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Auto-Submit Aktif
                </span>
                <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shadow-2xs">Hardware Scanner Only</span>
              </div>
              {gunWarn ? (
                <p id="gun-manual-warning" role="alert" className="text-[11px] text-rose-600 font-bold">{gunWarn}</p>
              ) : (
                <p className="text-[11px] text-slate-400 font-medium">Bebas tekan Enter • Cukup tembak barcode kartu secara berurutan</p>
              )}
            </form>
          </div>
        )}
      </div>

      {/* Riwayat Scan Absensi Hari Ini */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden transition-all duration-200">
        <button type="button" onClick={() => { setHistoryOpen((o) => !o); setLimit(30); }} aria-expanded={historyOpen} className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition select-none bg-white">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 id="scanner-history-title-text" className="font-extrabold text-sm sm:text-base text-slate-900">Riwayat Scan Absensi Hari Ini</h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Menampilkan seluruh scan absensi hari ini (klik untuk membuka/menutup)</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span id="history-toggle-label" className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 hidden sm:inline-flex items-center">
              <span>{historyOpen ? 'Tutup Daftar' : 'Lihat Daftar Absen'}</span>
            </span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600">
              <ChevronDown id="history-chevron-icon" className={`w-4 h-4 transition-transform duration-200${historyOpen ? ' rotate-180' : ''}`} aria-hidden="true" />
            </div>
          </div>
        </button>

        {historyOpen && (
          <div id="today-scan-history-panel" className="border-t border-slate-200 p-4 sm:p-6 bg-slate-50/50 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2.5 pb-3 border-b border-slate-200">
              <span className="text-xs font-bold text-slate-600">Daftar Scan Absensi (<span id="history-wh-name" className="font-black text-slate-900">Gudang {warehouse}</span>):</span>
              <button type="button" onClick={loadRecords} className="text-xs font-bold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-100 border border-slate-300 px-3.5 py-1.5 rounded-xl transition flex items-center shadow-2xs">
                Segarkan Data
              </button>
            </div>
            <div id="scanner-today-records-list" className="w-full">
              {records === null ? (
                <div className="p-8 text-center text-xs text-slate-400 font-medium bg-white rounded-2xl border border-dashed border-slate-200">Memuat data...</div>
              ) : records.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-medium bg-white rounded-2xl border border-dashed border-slate-200">Belum ada riwayat scan absensi hari ini di Gudang {warehouse}.</div>
              ) : (
                <>
                  <div className="overflow-x-auto custom-scroll bg-white rounded-2xl border border-slate-200 shadow-2xs">
                    <table className="w-full min-w-[860px] text-left text-xs border-collapse">
                      <thead className="bg-slate-100/90 text-slate-700 font-black uppercase text-[11px] border-b border-slate-200">
                        <tr>
                          <th className="p-3.5 w-12 text-center whitespace-nowrap">No</th>
                          <th className="p-3.5 min-w-[105px] whitespace-nowrap">Tanggal</th>
                          <th className="p-3.5 min-w-[190px] whitespace-nowrap">Nama Karyawan</th>
                          <th className="p-3.5 min-w-[110px] whitespace-nowrap">NIK</th>
                          <th className="p-3.5 min-w-[110px] whitespace-nowrap">Outsourcing</th>
                          <th className="p-3.5 min-w-[125px] whitespace-nowrap">Departemen</th>
                          <th className="p-3.5 min-w-[125px] whitespace-nowrap">Jam Masuk</th>
                          <th className="p-3.5 min-w-[125px] text-center whitespace-nowrap">Status Masuk</th>
                          <th className="p-3.5 min-w-[135px] whitespace-nowrap">Jam Pulang</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {shown.map((a, idx) => {
                          const isLate = a.checkInStatus === 'late';
                          const showNote = a.notes && !['Tepat Waktu', 'Terlambat', '-'].includes(a.notes);
                          return (
                            <tr key={a.id} className="hover:bg-slate-50 transition">
                              <td className="p-3.5 text-center font-bold text-slate-400 font-mono whitespace-nowrap">{idx + 1}</td>
                              <td className="p-3.5 font-mono font-bold text-slate-700 whitespace-nowrap">{fmtDate(a.date)}</td>
                              <td className="p-3.5 font-extrabold text-slate-900 text-sm whitespace-nowrap">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-7 h-7 rounded-lg bg-slate-900 text-white font-black text-xs flex items-center justify-center shrink-0">{String(a.userName || 'K').charAt(0).toUpperCase()}</div>
                                  <span className="whitespace-nowrap">{a.userName}</span>
                                </div>
                              </td>
                              <td className="p-3.5 font-mono font-bold text-slate-700 whitespace-nowrap">{a.userNik}</td>
                              <td className="p-3.5 font-bold text-slate-800 whitespace-nowrap">{a.outsource || 'Internal'}</td>
                              <td className="p-3.5 font-semibold text-slate-600 uppercase text-[11px] whitespace-nowrap">{a.dept || 'STAFF'}</td>
                              <td className="p-3.5 font-mono font-bold text-slate-900 whitespace-nowrap">{fmtTime(a.checkInTime)}</td>
                              <td className="p-3.5 text-center whitespace-nowrap">
                                <span className={`inline-flex items-center justify-center px-3 py-1 rounded-xl text-xs font-black whitespace-nowrap shadow-2xs ${isLate ? 'bg-amber-50 text-amber-900 border border-amber-300' : 'bg-emerald-50 text-emerald-900 border border-emerald-300'}`}>
                                  {isLate ? 'Terlambat' : 'Tepat Waktu'}
                                </span>
                                {showNote && <div className="text-[10px] text-slate-500 font-medium mt-0.5 italic whitespace-nowrap">{a.notes}</div>}
                              </td>
                              <td className="p-3.5 font-mono font-bold whitespace-nowrap">
                                {a.checkOutTime ? <span className="text-slate-900">{fmtTime(a.checkOutTime)}</span>
                                  : a.state === 'miss_scan' ? <span className="text-rose-600 font-bold not-italic">Miss Scan (-)</span>
                                    : <span className="text-amber-600 font-bold not-italic">Sedang Shift</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {records.length > shown.length && (
                    <div className="p-3 text-center bg-slate-100/70 rounded-xl border border-slate-200 mt-2.5 flex items-center justify-between flex-wrap gap-2">
                      <span className="text-xs text-slate-600 font-medium">Menampilkan {shown.length} dari {records.length} data scan absensi hari ini.</span>
                      <button type="button" onClick={() => setLimit(99999)} className="text-xs font-bold text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-50 border border-blue-200 px-3.5 py-1.5 rounded-xl transition shadow-2xs">
                        Tampilkan Semua ({records.length} Data)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {toast && <AttendanceToast key={toast.seq} toast={toast} onClose={closeToast} />}
      {early && <EarlyCheckoutModal info={early} onResult={onEarlyResult} />}
    </div>
  );
}
