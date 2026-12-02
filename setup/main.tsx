import { createRoot } from 'react-dom/client'
import { closePreviewSession } from './client/claude-backend.ts'
import { dismissSettings, type SettingsWindowApi } from '@voicemesh/composer/desktop'
import '@voicemesh/settings-editor/style.css'
import './shell.css'
import { SettingsShell } from './client/settings-shell.tsx'

const settingsWindow = window as Window & { __TAURI__?: SettingsWindowApi }

async function closeSettings(): Promise<void> {
  await dismissSettings(settingsWindow.__TAURI__, closePreviewSession)
}

const locale = new URLSearchParams(location.search).get('locale') || 'en'
document.documentElement.lang = locale
window.addEventListener('pagehide', () => { void closePreviewSession() })

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
  const theme = new URLSearchParams(location.search).get('theme')
  if (!theme || theme === 'auto') document.documentElement.dataset.theme = event.matches ? 'dark' : 'light'
})

function SettingsApp() {
  return <SettingsShell locale={locale} onClose={settingsWindow.__TAURI__ ? () => { void closeSettings() } : undefined} />
}

createRoot(document.getElementById('app')!).render(<SettingsApp />)
