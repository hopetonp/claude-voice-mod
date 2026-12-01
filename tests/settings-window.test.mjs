import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createSettingsWindowController } from '../host/settings-window.js'

function fixture() {
  const children = []
  const controller = createSettingsWindowController({ findBinary: () => 'settings',
    launch() {
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stdin: new PassThrough() })
      child.finish = code => {
        child.stdout.end()
        child.emit('close', code)
      }
      children.push(child)
      return child
    },
  })
  return { ...controller, children }
}

const url = 'http://localhost:61445/setup/?sessionId=one'

test('the launcher ignores requests from any session while Settings is starting or open', async () => {
  const { open, children } = fixture()
  let closed = 0
  const first = open(url, { onClosed: () => closed++ })
  await Promise.all([open(url), open(url.replace('one', 'two'))])
  assert.equal(children.length, 1, 'startup owns the only launch slot')
  let commands = ''
  children[0].stdin.on('data', chunk => { commands += chunk })
  children[0].stdout.write('settings-ready\n')
  await first
  await open(url.replace('one', 'two'))
  assert.equal(children.length, 1)
  assert.equal(commands, '', 'the gear sends no commands to a running editor')
  assert.equal(closed, 0)
  children[0].finish(0)
  assert.equal(closed, 1)
  const reopen = open(url)
  await Promise.resolve()
  assert.equal(children.length, 2)
  children[1].stdout.write('settings-ready\n')
  await reopen
  children[1].finish(0)
})

test('native quit and a startup failure both release ownership for the next click', async () => {
  const { open, children } = fixture()
  const first = open(url)
  await Promise.resolve()
  children[0].stdout.write('settings-ready\n')
  await first
  children[0].finish(0)
  const failed = open(url)
  await Promise.resolve()
  children[1].finish(1)
  await assert.rejects(failed, /exited before opening/)
  const reopen = open(url)
  await Promise.resolve()
  children[2].stdout.write('settings-ready\n')
  await reopen
  children[2].finish(0)
})
