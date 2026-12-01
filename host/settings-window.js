import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

export function settingsWindowBinary(platform = process.platform, env = process.env) {
  const name = platform === 'win32' ? 'voicemesh-settings-window.exe' : 'voicemesh-settings-window'
  return [env.VOICE_SETTINGS_WINDOW_BINARY,
    ...(platform === 'darwin' ? [join(root, 'settings-window', 'src-tauri', 'target', 'release', 'bundle', 'macos', 'VoiceMesh Settings.app', 'Contents', 'MacOS', name)] : []),
    join(root, 'settings-window', 'src-tauri', 'target', 'release', name)]
    .filter(Boolean).find(existsSync) ?? null
}

export function createSettingsWindowController({ launch = spawn, findBinary = settingsWindowBinary } = {}) {
  let current = null
  let stopped = false

  const open = async (url, { onClosed } = {}) => {
    if (stopped) throw new Error('VoiceMesh is shutting down')
    // Reserve the only editor process before waiting for it to open. Requests
    // from any session during startup or while it is open do nothing.
    if (current) return
    const binary = findBinary()
    if (!binary) throw new Error('VoiceMesh settings window is not built; run npm run settings:window:build')
    const child = launch(binary, [url], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
    current = child
    const ready = Promise.withResolvers()
    let opened = false
    const output = createInterface({ input: child.stdout })
    output.on('line', line => {
      if (line !== 'settings-ready') return
      opened = true
      ready.resolve()
    })
    const ended = error => {
      if (current !== child) return
      current = null
      ready.reject(error)
      if (opened) onClosed?.()
    }
    child.once('error', ended)
    child.once('close', () => ended(new Error('Voice settings exited before opening')))
    try { await ready.promise } finally { output.close() }
  }

  return { open, stop() {
    stopped = true
    current?.stdin.end()
  } }
}

const settingsWindows = createSettingsWindowController()
export const openSettingsWindow = settingsWindows.open
export const stopSettingsWindows = settingsWindows.stop
