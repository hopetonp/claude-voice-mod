import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'

const run = promisify(execFile)
const desktopCheckMs = 15_000

// Inspect the main app, not Claude Code or an Electron helper left after app exit.
export async function desktopRunning({ platform = process.platform, execute = run, uid = process.getuid?.() } = {}) {
  try {
    if (platform === 'darwin') {
      const { stdout } = await execute('/bin/ps', ['-ax', '-o', 'comm='], { timeout: 2000, maxBuffer: 4 * 1024 * 1024 })
      return stdout.split('\n').some(command => /\/Claude\.app\/Contents\/MacOS\/Claude$/.test(command.trim()))
    }
    if (platform === 'win32') {
      const { stdout } = await execute('tasklist.exe', ['/FI', 'IMAGENAME eq Claude.exe', '/FO', 'CSV', '/NH'], { timeout: 2000, windowsHide: true })
      return stdout.split('\n').some(line => /^"Claude\.exe",/i.test(line.trim()))
    }
    if (platform === 'linux') {
      const { stdout } = await execute('/bin/ps', ['-u', String(uid), '-ww', '-o', 'state=,args='], {
        timeout: 2000, maxBuffer: 4 * 1024 * 1024,
      })
      return stdout.split('\n').some(line => {
        const [state, command, ...args] = line.trim().split(/\s+/)
        return state !== 'Z'
          && ['/usr/lib/claude-desktop/claude-desktop', '/usr/bin/claude-desktop', 'claude-desktop'].includes(command)
          && !args.some(arg => arg === '--type' || arg.startsWith('--type='))
      })
    }
  } catch (error) {
    // A failed process query is not evidence that the app exited.
    console.error(`VoiceMesh desktop lifecycle check failed: ${error.message}`)
  }
  return null
}

export function watchDesktop({ onExit, probe = desktopRunning, intervalMs = desktopCheckMs } = {}) {
  let absent = 0
  let checking = false
  const timer = setInterval(async () => {
    if (checking) return
    checking = true
    try {
      const running = await probe()
      absent = running === false ? absent + 1 : 0
      // Allow a brief process handover during a desktop update or restart.
      if (absent >= 2) {
        clearInterval(timer)
        console.info('Claude Desktop exited; stopping VoiceMesh host')
        await onExit()
      }
    } finally { checking = false }
  }, intervalMs)
  timer.unref()
  return () => clearInterval(timer)
}

// The login launcher only checks for Claude while the voice host is stopped.
export async function superviseDesktop({ signal, launch, probe = desktopRunning, intervalMs = desktopCheckMs }) {
  while (!signal.aborted) {
    const running = await probe()
    if (running === true && !signal.aborted) await launch(signal)
    if (signal.aborted) break
    try { await delay(intervalMs, undefined, { signal }) }
    catch (error) { if (error.name !== 'AbortError') throw error }
  }
}
