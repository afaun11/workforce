import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Font lokal (aplikasi lama memuat Google Fonts: Inter 300-900, Plus Jakarta Sans 300-900 + italic)
import '@fontsource/plus-jakarta-sans/300.css'
import '@fontsource/plus-jakarta-sans/400.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@fontsource/plus-jakarta-sans/800.css'
import '@fontsource/plus-jakarta-sans/400-italic.css'
import '@fontsource/plus-jakarta-sans/600-italic.css'
import '@fontsource/inter/300.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/inter/900.css'
import './index.css'
import './styles/motion.css'
import App from './App.jsx'
import { initUiPreferences } from './lib/ui.js'

// Tema & font dipasang sebelum render pertama (aplikasi lama: skrip "Zero Flash" + initAppTheme/initAppFont).
initUiPreferences()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
