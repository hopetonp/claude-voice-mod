import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { createSettingsWindowController } from '../host/settings-window.js'

function fixture() {
  const children = []
  const controller = createSettingsWindowController({ findBinary: () => 'settings',
    launch() {
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), exitCode: null, signalCode: null })
      child.kill = signal => { child.signalCode = signal; return true }
      child.finish = code => {
        child.exitCode = code
        child.stdout.end()
        child.emit('close')
      }
      children.push(child)
      return child
    },
  })
  return { ...controller, children }
}

const url = 'http://localhost:61445/setup/?sessionId=one'

test('gear close and reopen wait for process exit and for the replacement to be visible', async () => {
  const { toggle, children } = fixture()
  let closed = 0
  const open = toggle(url, { onClosed: () => closed++ })
  await Promise.resolve()
  const repeatedOpen = toggle(url)
  children[0].stdout.write('settings-ready\n')
  await open
  await repeatedOpen
  assert.equal(children[0].signalCode, null, 'a click during startup does not close the new window')
  const close = toggle(url)
  const reopen = toggle(url)
  await new Promise(setImmediate)
  assert.equal(children[0].signalCode, 'SIGTERM')
  assert.equal(children.length, 1)
  children[0].finish(null)
  await close
  await new Promise(setImmediate)
  assert.equal(closed, 1)
  assert.equal(children.length, 2)
  children[1].stdout.write('settings-ready\n')
  await reopen
  children[1].finish(0)
})

test('native quit and a startup failure both release ownership for the next click', async () => {
  const { toggle, children } = fixture()
  const open = toggle(url)
  await Promise.resolve()
  children[0].stdout.write('settings-ready\n')
  await open
  children[0].finish(0)
  const failed = toggle(url)
  await Promise.resolve()
  children[1].finish(1)
  await assert.rejects(failed, /exited before the window was ready/)
  const reopen = toggle(url)
  await Promise.resolve()
  children[2].stdout.write('settings-ready\n')
  await reopen
  children[2].finish(0)
})
