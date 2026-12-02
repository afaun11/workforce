import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Isi public/ disalin apa adanya ke dist/ (dan ke image Docker). Penjaga: build GAGAL bila ada kode backend,
// .env, index.html lama, atau data di public/ — jangan sampai kredensial / data karyawan ikut ter-deploy.
// File acuan aplikasi lama ada di legacy/ (BUKAN public/).
function guardPublicDir() {
  const forbidden = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return ['backend', 'data', 'js'].includes(e.name) ? [p] : forbidden(p)
    return /^\.env(\..+)?$/.test(e.name) || /\.(php|html|sql|json)$/i.test(e.name) && e.name !== 'version.json' ? [p] : []
  })
  return {
    name: 'guard-public-dir',
    apply: 'build',
    buildStart() {
      const bad = existsSync('public') ? forbidden('public') : []
      if (bad.length) this.error(`Tidak boleh ada di public/: ${bad.join(', ')} (aplikasi lama = legacy/, backend = backend/)`)
    },
  }
}

// API dev (npm --prefix backend run dev) mendengarkan di 127.0.0.1:3005 — lihat backend/.env.
const API_TARGET = 'http://127.0.0.1:3005'

// Versi aplikasi = public/version.json saat build. Naikkan "version" (format YYYYMMDD_vN) setiap rilis: HP yang
// masih membuka versi lama akan melihat "Pembaruan Sistem Tersedia" (src/components/UpdateBanner.jsx).
const APP_VERSION = JSON.parse(readFileSync('public/version.json', 'utf8')).version

// https://vite.dev/config/
export default defineConfig({
  // npm run dev = HTTPS (sertifikat self-signed lokal) supaya kamera & GPS bisa dicoba dari HP di jaringan yang
  // sama: https://<IP-laptop>:5175. Browser akan memperingatkan sertifikat — pilih "Lanjutkan". Hanya dev server;
  // produksi tetap HTTP di container di belakang reverse proxy HTTPS milik Tech. DEV_HTTP=1 untuk kembali ke HTTP.
  plugins: [react(), guardPublicDir(), ...(process.env.DEV_HTTP === '1' ? [] : [basicSsl({ name: 'wfm-medika-dev' })])],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/health': { target: API_TARGET, changeOrigin: false },
    },
  },
  build: {
    chunkSizeWarningLimit: 1500,
  },
})
