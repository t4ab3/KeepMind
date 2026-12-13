import { createRoot } from 'react-dom/client'
import { App } from './App'
import { loadAll } from './store'
import { startAutoBackup } from './lib/io'
import './lib/api'
import '@fontsource/literata/cyrillic-500.css'
import '@fontsource/literata/latin-500.css'
import './styles.css'

document.documentElement.dataset.theme = JSON.parse(localStorage.getItem('keepmind.ui') || '{}').theme ?? 'dark'
createRoot(document.getElementById('root')!).render(<App />)
loadAll()
  .then(startAutoBackup)
  .catch((e) => {
    console.error(e)
    const el = document.createElement('div')
    el.style.cssText = 'padding:40px;font-family:system-ui;color:#e66'
    el.textContent = 'Не удалось открыть локальную базу: ' + String(e?.message ?? e)
    document.body.replaceChildren(el)
  })
