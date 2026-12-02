// Tailwind v3.4 — versi yang sama dengan cdn.tailwindcss.com di aplikasi lama (legacy/index.html), supaya nama
// kelas & hasil tampilannya identik. Warna/font di bawah disalin dari blok `tailwind.config` aplikasi lama.
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--app-font)', 'Plus Jakarta Sans', 'Inter', 'sans-serif'],
        serif: ['Times New Roman', 'Times', 'Liberation Serif', 'serif'],
      },
      colors: {
        medika: { 50: '#f0fdfa', 500: '#14b8a6', 600: '#0d9488', 700: '#0f766e', 800: '#115e59', 900: '#134e4a' },
        mbi: { DEFAULT: '#0284c7', light: '#e0f2fe', dark: '#0369a1' },
        mai: { DEFAULT: '#7c3aed', light: '#f3e8ff', dark: '#6d28d9' },
      },
    },
  },
  plugins: [],
}
