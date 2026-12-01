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
  let queue = Promise.resolve()
  let stopped = false

  const close = async window => {
    if (window.child.exitCode !== null || window.child.signalCode !== null) {
      await window.exited
      return
    }
    window.child.kill('SIGTERM')
    const deadline = setTimeout(() => window.child.kill('SIGKILL'), 2000)
    try { await window.exited } finally { clearTimeout(deadline) }
  }

  const toggle = (url, { onClosed } = {}) => {
    // A second click during startup belongs to the same open attempt. It
    // must not queue a close that runs as soon as the first window appears.
    if (current?.url === url && current.opening) return current.opening
    const operation = queue.then(async () => {
      if (stopped) throw new Error('VoiceMesh is shutting down')
      if (current) {
        const previous = current
        const alreadyExiting = previous.child.exitCode !== null || previous.child.signalCode !== null
        await close(previous)
        if (!alreadyExiting && previous.url === url) return
        if (stopped) throw new Error('VoiceMesh is shutting down')
      }
      const binary = findBinary()
      if (!binary) throw new Error('VoiceMesh settings window is not built; run npm run settings:window:build')
      const child = launch(binary, [url], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      const exited = Promise.withResolvers()
      const ready = Promise.withResolvers()
      const window = { child, url, exited: exited.promise, opening: operation }
      current = window
      const output = createInterface({ input: child.stdout })
      output.on('line', line => { if (line === 'settings-ready') ready.resolve() })
      child.once('error', ready.reject)
      child.once('close', () => {
        if (current === window) current = null
        exited.resolve()
        ready.reject(new Error('Voice settings exited before the window was ready'))
        onClosed?.()
      })
      const deadline = setTimeout(() => ready.reject(new Error('Voice settings did not become ready')), 10000)
      try {
        await ready.promise
        window.opening = null
      }
      catch (error) {
        await close(window)
        throw error
      } finally { clearTimeout(deadline); output.close() }
    })
    queue = operation.catch(() => {})
    return operation
  }

  return { toggle, stop() {
    stopped = true
    if (current) current.child.kill('SIGTERM')
  } }
}

const settingsWindows = createSettingsWindowController()
export const openSettingsWindow = settingsWindows.toggle
export const stopSettingsWindows = settingsWindows.stop
