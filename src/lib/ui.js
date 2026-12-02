// Tema warna & font — port APP_THEMES / applyAppTheme() / FONT_PRESETS / applyWebFont() dari legacy/index.html.
// Variabel warna tema sendiri ada di CSS (html.theme-navy, dst. di index.css); di sini cukup mengganti class.
// Tema = pengaturan SISTEM (diatur Admin/Manager, dibaca dari /api/ui-settings, disimpan juga di localStorage
// supaya tidak berkedip saat dibuka). Font = preferensi per perangkat (localStorage), sama seperti aplikasi lama.

export const APP_THEMES = {
  navy: { name: 'Biru Navy', className: 'theme-navy' },
  emerald: { name: 'Emerald Medika', className: 'theme-emerald' },
  indigo: { name: 'Royal Indigo', className: 'theme-indigo' },
};

export const FONT_PRESETS = {
  'plus-jakarta': "'Plus Jakarta Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  inter: "'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  times: "'Times New Roman', Times, 'Liberation Serif', Georgia, serif",
};

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // abaikan (mode privat)
    }
  },
};

const THEME_CLASSES = Object.values(APP_THEMES).map((t) => t.className);

export function applyAppTheme(themeKey, save = true) {
  const key = APP_THEMES[themeKey] ? themeKey : 'navy';
  for (const el of [document.documentElement, document.body]) {
    el.classList.remove(...THEME_CLASSES);
    el.classList.add(APP_THEMES[key].className);
  }
  if (save) store.set('wfm_app_theme', key);
  return key;
}

export function applyWebFont(fontKey, save = true) {
  const key = FONT_PRESETS[fontKey] ? fontKey : 'plus-jakarta';
  const value = FONT_PRESETS[key];
  document.documentElement.style.setProperty('--app-font', value);
  document.body.style.setProperty('--app-font', value);
  document.body.style.fontFamily = value;
  if (save) store.set('wfm_app_font', key);
  return key;
}

/** Dipanggil sekali sebelum render pertama (aplikasi lama: initAppTheme() + initAppFont()). */
export function initUiPreferences() {
  applyAppTheme(store.get('wfm_app_theme') || 'navy', false);
  applyWebFont(store.get('wfm_app_font') || 'plus-jakarta', false);
}

export const sidebarPref = {
  get: () => store.get('wfm_sidebar_collapsed') === 'true',
  set: (v) => store.set('wfm_sidebar_collapsed', v ? 'true' : 'false'),
};
