// Pembatas percobaan di memori (OWASP ASVS V6). Aplikasi lama tidak membatasi percobaan login.
// Satu proses Node melayani semua request, jadi hitungan di memori cukup. Bila nanti dijalankan multi-proses /
// beberapa container, pindahkan hitungan ke tabel DB.

export class FailureLimiter {
  /** @param {{max: number, windowMs: number}} opts  max kejadian per kunci dalam jendela waktu */
  constructor({ max, windowMs }) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map(); // kunci -> array waktu (ms)
  }

  #recent(key, now) {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  /** Detik sampai boleh mencoba lagi; 0 = boleh sekarang. */
  retryAfter(key, now = Date.now()) {
    const list = this.#recent(key, now);
    if (list.length < this.max) return 0;
    return Math.max(1, Math.ceil((list[0] + this.windowMs - now) / 1000));
  }

  hit(key, now = Date.now()) {
    const list = this.#recent(key, now);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) for (const k of this.hits.keys()) this.#recent(k, now); // batas memori
  }

  reset(key) {
    this.hits.delete(key);
  }
}

/** IP klien. Di belakang reverse proxy, TRUST_PROXY harus diset agar req.ip = IP asli. */
export const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'unknown';
