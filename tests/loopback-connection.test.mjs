import assert from 'node:assert/strict'
import test from 'node:test'

const loopback = 'http://127.0.0.1:61445'
const invalidOrigins = [
  'https://example.invalid',
  'http://192.168.1.20:61445',
  'http://127.0.0.1.example.invalid:61445',
  'http://127.0.0.1:61445@example.invalid',
  'http://127.0.0.1:61445/extra',
  'http://127.0.0.1:65536',
]

test('the controls only send bridge requests to the packaged loopback origin', async () => {
  const { register } = await import('../controls-plugin/hooks/register.js')
  const handlers = new Map()
  register((name, options, handler) => handlers.set(name, handler ?? options))
  const requests = []
  let origin
  const $ = {
    env: { get: async () => '/home/test' },
    fs: {
      exists: async path => path.endsWith('com.voicemesh.claude-host.plist'),
      read: async () => JSON.stringify({ url: origin, token: 'test-token' }),
    },
    clock: { every() {} },
    process: { spawn: async function* () {} },
    session: { id: async () => 'test-session', cwd: async () => '/project' },
    ui: { invalidate() {} },
    http: { fetch: async (url, options) => {
      requests.push({ url, auth: options.headers.Authorization, redirect: options.redirect })
      return { ok: true, text: '{}' }
    } },
  }
  const attach = () => handlers.get('session.attach')($, { surface: 'desktop' }, async event => event)
  for (origin of invalidOrigins) await attach()
  assert.deepEqual(requests, [])

  origin = loopback
  await attach()
  assert.ok(requests.every(({ redirect }) => redirect === 'manual'), 'the bridge must not follow a redirect')
  assert.ok(requests.some(({ url, auth }) => url.startsWith(loopback + '/api/state?') && auth === 'Bearer test-token'))
  assert.ok(requests.some(({ url, auth }) => url === loopback + '/api/claude/select' && auth === 'Bearer test-token'))
})
