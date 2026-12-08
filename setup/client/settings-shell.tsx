import { useEffect, useState } from 'react'
import { createTranslator, VoiceSettingsEditor } from '@voicemesh/settings-editor'
import { claudeBackend, codingDiagnostics, requestUpdateCheck, installUpgrade, type UpdateCheck } from './claude-backend.ts'
import { CodingDiagnostics } from './coding-diagnostics.tsx'
import { voiceText } from '../../hooks/voice-status-i18n.js'

declare const __VOICEMESH_COMPOSER_VERSION__: string
declare const __VOICE_MOD_VERSION__: string

const sections = ['display', 'provider', 'conversation', 'troubleshooting'] as const
const sectionStorageKey = 'voicemesh-claude-settings-section'
const labels = { display: 'shell.general', provider: 'shell.provider', conversation: 'shell.conversation' }
const descriptions = { display: 'shell.generalSummary', provider: 'shell.providerSummary', conversation: 'shell.conversationSummary' }

function savedSection(): typeof sections[number] {
  try {
    const saved = localStorage.getItem(sectionStorageKey)
    return sections.find(section => section === saved) ?? 'provider'
  } catch { return 'provider' }
}

/** Claude-specific recovery belongs in the harness, alongside the shared editor. */
export function SettingsShell({ locale, onClose }: { locale: string; onClose?: () => void }) {
  const [section, setSection] = useState<typeof sections[number]>(savedSection)
  const [updateState, setUpdateState] = useState<'idle' | 'pending' | 'complete' | 'failed'>('idle')
  const [installing, setInstalling] = useState(false)
  const [update, setUpdate] = useState<UpdateCheck | null>(null)
  const checkUpdates = async () => {
    setUpdateState('pending')
    try { setUpdate(await requestUpdateCheck()); setUpdateState('complete') }
    catch { setUpdateState('failed') }
  }
  const [canRelease, setCanRelease] = useState<boolean | null>(null)
  useEffect(() => {
    try { localStorage.setItem(sectionStorageKey, section) } catch { /* Settings still work if storage is unavailable. */ }
  }, [section])
  useEffect(() => {
    let active = true
    async function check() {
      try {
        const data = await codingDiagnostics.check()
        if (active) setCanRelease(!!data.task?.canRelease)
      } catch { if (active) setCanRelease(false) }
    }
    void check()
    const timer = setInterval(() => { void check() }, 3000)
    return () => { active = false; clearInterval(timer) }
  }, [])
  useEffect(() => { if (canRelease === false && section === 'troubleshooting') setSection('display') }, [canRelease, section])
  const visibleSection = section === 'troubleshooting' && canRelease !== true ? 'display' : section
  const t = createTranslator(locale)
  const { userAgent } = navigator
  const linux = userAgent.includes('Linux')
  const frame = userAgent.includes('Macintosh') ? ' macos-window' : userAgent.includes('Windows') ? ' windows-window' : ''
  return <div className={`vm-settings-shell${frame}`}>
    {onClose && <div className="window-chrome"><button className="window-close" type="button" aria-label={t('shell.close')} onClick={onClose}>✕</button></div>}
    <div className="settings-layout">
      <nav className="settings-sidebar" aria-label={t('shell.navigation')}>
        <div className="settings-sidebar-label" data-tauri-drag-region={linux && onClose ? '' : undefined}>{t('shell.title')}</div>
        {sections.filter(id => id !== 'troubleshooting' || canRelease === true).map(id => <button key={id} type="button" className={`settings-nav-item${visibleSection === id ? ' selected' : ''}`}
          aria-current={visibleSection === id ? 'page' : undefined} onClick={() => setSection(id)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            {id === 'provider' ? <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M6 10a6 6 0 0 0 12 0M12 16v5M8 21h8" /></>
              : id === 'conversation' ? <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H4l2.2-3.5A7.5 7.5 0 1 1 20 11.5Z" />
              : id === 'troubleshooting' ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16v1" /></>
              : <><circle cx="12" cy="12" r="3" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3M16 8l3-3" /></>}
          </svg>
          <span>{id === 'troubleshooting' ? voiceText(locale, 'troubleshooting.tab') : t(labels[id])}</span>
        </button>)}
      </nav>
      <div className="settings-main">
        <header className="settings-section-header"><h1>{visibleSection === 'troubleshooting' ? voiceText(locale, 'troubleshooting.tab') : t(labels[visibleSection])}</h1>
          {visibleSection === 'troubleshooting' ? <p>{voiceText(locale, 'troubleshooting.summary')}</p>
            : t(descriptions[visibleSection]) && <p>{t(descriptions[visibleSection])}</p>}</header>
        {visibleSection === 'troubleshooting' ? <CodingDiagnostics locale={locale} /> : <VoiceSettingsEditor backend={claudeBackend} locale={locale}
          activeSection={visibleSection} voiceSelector="dropdown" title={t('settings.titleForHost', { host: 'Claude' })}
          footerRight={<div className="settings-footer-info">
            <div className="settings-update-check"><button type="button" disabled={updateState === 'pending'} onClick={() => void checkUpdates()}>
              {voiceText(locale, updateState === 'pending' ? 'update.requesting' : 'update.check')}
            </button><div role="status" aria-live="polite">
              {updateState === 'failed' && voiceText(locale, 'update.failed')}
              {updateState === 'complete' && update && <>
                {voiceText(locale, update.updateAvailable ? 'update.available' : 'update.current', update)}
                {update.updateAvailable && <> <button type="button" className="settings-install-update" disabled={installing} onClick={() => {
                  setInstalling(true)
                  void installUpgrade(update.latest).then(() => onClose?.()).catch(() => {
                    setInstalling(false)
                    setUpdateState('failed')
                  })
                }}>{voiceText(locale, 'update.install')}</button></>}
              </>}
            </div></div>
            <div className="settings-footer-versions" aria-label={t('shell.installedVersions')}>
            <div>{t('shell.composerVersion', { version: __VOICEMESH_COMPOSER_VERSION__ })}</div>
            <div>{t('shell.voiceModVersion', { version: __VOICE_MOD_VERSION__ })} · Beta</div>
          </div></div>}
          providers={{ 'openai-live': 'GPT Live', openai: 'OpenAI Realtime', xai: 'xAI Grok', gemini: 'Gemini Live' }} />}
      </div>
    </div>
  </div>
}
