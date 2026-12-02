import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { superviseDesktop } from '../host/desktop-lifecycle.js'

const { assertNodeVersion } = await import('./node-requirement.cjs').catch(() => import('../npm-installer/node-requirement.cjs'))
assertNodeVersion()

const stop = new AbortController()
process.once('SIGINT', () => stop.abort())
process.once('SIGTERM', () => stop.abort())
const host = fileURLToPath(new URL('./launch-host.js', import.meta.url))

await superviseDesktop({
  signal: stop.signal,
  async launch(signal) {
    const child = spawn(process.execPath, ['--max-semi-space-size=2', host, ...process.argv.slice(2)], {
      stdio: 'inherit', windowsHide: true,
    })
    const terminate = () => child.kill('SIGTERM')
    signal.addEventListener('abort', terminate, { once: true })
    try {
      const [code, reason] = await once(child, 'exit')
      if (!signal.aborted && code !== 0) console.error(`VoiceMesh host exited: ${code ?? reason}`)
    } catch (error) {
      console.error(`Could not start VoiceMesh host: ${error.message}`)
    } finally {
      signal.removeEventListener('abort', terminate)
    }
  },
})
