// Suara notifikasi presensi — port dari legacy/index.html:
//   unlockAudioContextOnGesture(), playOfficialAudio() -> file resmi "suara absen-berhasil/gagal.mpeg"
//   -> cadangan synthesizer (playSynthesizedSuccessChime / playSynthesizedErrorBuzz), lalu suara TTS opsional
//   (speakNotification, aktif bila wfm_sound_voice_enabled = 'true').
// Suara kustom dari Admin (Pengaturan Suara) disimpan di server dan dimuat lewat loadCustomSounds().
import { api } from './api.js';

const FILES = { success: '/audio/suara%20absen-berhasil.mpeg', error: '/audio/suara%20absen-gagal.mpeg' };
let audioCtx = null;
let unlocked = false;
const elements = {};

function ctx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function el(kind) {
  if (!elements[kind]) {
    const a = new Audio(FILES[kind]);
    a.preload = 'auto';
    elements[kind] = a;
  }
  return elements[kind];
}

/** Pakai suara kustom (data URL) atau kembali ke file resmi bila null. */
export function setCustomSound(kind, dataUrl) {
  const a = new Audio(dataUrl || FILES[kind]);
  a.preload = 'auto';
  elements[kind] = a;
}

/** Ambil suara kustom dari server (semua HP scanner memakai suara yang sama). Kembalikan { success, error }. */
export async function loadCustomSounds() {
  try {
    const { sounds } = await api('/api/sound-settings');
    for (const kind of ['success', 'error']) setCustomSound(kind, sounds?.[kind]?.dataUrl || null);
    return sounds;
  } catch {
    return { success: null, error: null };
  }
}

/** Buka kunci audio HP (iOS/Android hanya mengizinkan suara setelah sentuhan pengguna). */
export function unlockAudio() {
  if (unlocked) return;
  try {
    const c = ctx();
    if (c) {
      const buffer = c.createBuffer(1, 1, 22050);
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.connect(c.destination);
      src.start(0);
    }
    for (const kind of ['success', 'error']) {
      const a = el(kind);
      a.muted = true;
      a.play().then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; });
    }
    unlocked = true;
  } catch {
    // perangkat tanpa audio
  }
}

/** Pasang pembuka kunci di sentuhan pertama (aplikasi lama: globalUnlockTriggers). Kembalikan fungsi pelepas. */
export function installAudioUnlock() {
  const events = ['touchstart', 'touchend', 'click', 'keydown', 'pointerdown'];
  const handler = () => {
    unlockAudio();
    if (unlocked) events.forEach((e) => document.removeEventListener(e, handler, true));
  };
  events.forEach((e) => document.addEventListener(e, handler, { capture: true, passive: true }));
  return () => events.forEach((e) => document.removeEventListener(e, handler, true));
}

function synth(isSuccess) {
  const c = ctx();
  if (!c) return;
  const now = c.currentTime;
  const notes = isSuccess
    ? [{ f: 523.25, s: 0, d: 0.22, v: 0.38 }, { f: 659.25, s: 0.08, d: 0.22, v: 0.38 }, { f: 783.99, s: 0.16, d: 0.28, v: 0.42 }, { f: 1046.5, s: 0.24, d: 0.4, v: 0.48 }]
    : [{ f: 360, f2: 260, s: 0, d: 0.15, v: 0.48 }, { f: 280, f2: 170, s: 0.19, d: 0.24, v: 0.52 }];
  for (const n of notes) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = isSuccess ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(n.f, now + n.s);
    if (n.f2) osc.frequency.exponentialRampToValueAtTime(n.f2, now + n.s + n.d);
    gain.gain.setValueAtTime(0.001, now + n.s);
    gain.gain.exponentialRampToValueAtTime(n.v, now + n.s + (isSuccess ? 0.02 : 0.015));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.s + n.d);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now + n.s);
    osc.stop(now + n.s + n.d);
  }
}

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'id-ID';
    u.rate = 1.05;
    const idVoice = window.speechSynthesis.getVoices().find((v) => v.lang && (v.lang.startsWith('id') || v.lang.includes('ID')));
    if (idVoice) u.voice = idVoice;
    window.speechSynthesis.speak(u);
  } catch {
    // TTS tidak tersedia
  }
}

function voiceAfter(isSuccess, reason) {
  let enabled = false;
  try {
    enabled = localStorage.getItem('wfm_sound_voice_enabled') === 'true';
  } catch {
    enabled = false;
  }
  if (!enabled) return;
  setTimeout(() => speak(isSuccess ? (reason ? `Absen berhasil, ${reason}` : 'Absen berhasil') : `Gagal, ${reason || 'silakan coba lagi'}`), 380);
}

/** playAttendanceSuccessSound / playAttendanceErrorSound. reason = nama depan (sukses) atau alasan (gagal). */
export function playAttendanceSound(isSuccess, reason = '') {
  unlockAudio();
  try {
    const a = el(isSuccess ? 'success' : 'error');
    a.muted = false;
    a.volume = 1;
    a.currentTime = 0;
    a.play().then(() => voiceAfter(isSuccess, reason)).catch(() => {
      synth(isSuccess);
      voiceAfter(isSuccess, reason);
    });
  } catch {
    synth(isSuccess);
    voiceAfter(isSuccess, reason);
  }
}
