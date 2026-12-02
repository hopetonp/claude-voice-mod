import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopRunning, superviseDesktop, watchDesktop } from '../host/desktop-lifecycle.js'

const macMain = '/Applications/Claude.app/Contents/MacOS/Claude'
const probe = (platform, stdout) => desktopRunning({ platform, execute: async () => ({ stdout }) })

test('macOS detects the main desktop app, excluding helpers and Claude Code', async () => {
  assert.equal(await probe('darwin', `${macMain}\n`), true)
  assert.equal(await probe('darwin', '/Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper\n/usr/local/bin/claude\n'), false)
})

test('Windows detects Claude.exe without confusing claude CLI or a missing process', async () => {
  assert.equal(await probe('win32', '"Claude.exe","123","Console","1","50,000 K"\r\n'), true)
  assert.equal(await probe('win32', 'INFO: No tasks are running which match the specified criteria.\r\n'), false)
  assert.equal(await probe('win32', '"claude-code.exe","123"\n'), false)
})

test('an unavailable process query is unknown, not desktop exit', async () => {
  assert.equal(await desktopRunning({ platform: 'win32', execute: async () => { throw new Error('fixture timeout') } }), null)
})

test('desktop shutdown requires consecutive absences and runs only once', async () => {
  const states = [false, true, false, null, false, false]
  let probes = 0
  let exits = 0
  const stopped = new Promise(resolve => {
    const cancel = watchDesktop({ intervalMs: 5, probe: async () => { probes++; return states.shift() },
      onExit: () => { exits++; resolve(cancel) } })
  })
  // Keep the test alive while the production watcher correctly uses an unref timer.
  const keepAlive = setTimeout(() => {}, 1000)
  try {
    const cancel = await stopped
    cancel()
    assert.equal(probes, 6)
    assert.equal(exits, 1)
  } finally { clearTimeout(keepAlive) }
})


test('launcher waits for Claude, runs one host at a time, and restarts on reopen', async () => {
  const stop = new AbortController()
  const states = [false, null, true, false, true]
  const launches = []
  await superviseDesktop({
    signal: stop.signal,
    intervalMs: 1,
    probe: async () => states.shift(),
    launch: async signal => {
      assert.equal(signal, stop.signal)
      launches.push(states.length)
      if (launches.length === 2) stop.abort()
    },
  })
  assert.deepEqual(launches, [2, 0])
})

test('attaching to Claude Desktop selects the session without starting a process', async () => {
  const { register } = await import('../controls-plugin/hooks/register.js')
  const events = new Map()
  const requests = []
  register((name, callback) => events.set(name, callback))
  const $ = {
    clock: { every() {} },
    env: { get: async name => name === 'USERPROFILE' ? 'C:/Users/example' : undefined },
    fs: { read: async () => JSON.stringify({ url: 'http://127.0.0.1:61445', token: 'test-token' }) },
    session: { id: async () => 'test-session', cwd: async () => '/project' },
    ui: { invalidate() {} },
    http: { fetch: async (url, options) => {
      requests.push({ url, body: options.body })
      return { ok: true, text: '{}' }
    } },
  }
  await events.get('session.attach')($, { surface: 'desktop' }, async event => event)
  const selection = requests.find(request => request.url.endsWith('/api/claude/select'))
  assert.deepEqual(JSON.parse(selection.body), { sessionId: 'test-session', cwd: '/project' })
})
