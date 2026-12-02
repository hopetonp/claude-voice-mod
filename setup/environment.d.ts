import type { SettingsWindowApi } from '@voicemesh/composer/desktop'

declare global {
  const __VOICEMESH_COMPOSER_VERSION__: string
  const __VOICE_MOD_VERSION__: string

  interface Window {
    __TAURI__?: SettingsWindowApi
  }
}
