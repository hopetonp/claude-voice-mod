import assert from 'node:assert/strict'
import test from 'node:test'
import { traceTaskPersistence } from '../host/task-diagnostics.js'

test('distinguishes a stalled submission from a briefly started empty turn without logging its contents', async () => {
  let current = null
  const records = []
  const persist = traceTaskPersistence(async task => { current = task; return task }, () => current,
    (label, body) => records.push({ label, ...JSON.parse(body) }), () => 1000)
  const task = { id: 'request', sessionId: 'session', text: 'private spoken question', result: null,
    turnId: null, claimedAt: 900 }
  await persist({ ...task, status: 'queued' })
  await persist({ ...task, status: 'claimed', submissionState: 'not-started' })
  await persist({ ...task, status: 'submitting', submissionState: 'started' })
  assert.equal(records.at(-1).turnId, null, 'submission is distinct from a real turn start')
  await persist({ ...current, status: 'running', turnId: 'claude-turn' })
  await persist({ ...current, status: 'complete', result: '' })
  assert.deepEqual(records.map(row => row.status), ['queued', 'claimed', 'submitting', 'running', 'complete'])
  assert.equal(records.at(-1).resultCharacters, 0)
  assert.equal(records.at(-1).sinceClaimMs, 100)
  assert.ok(!JSON.stringify(records).includes(task.text))
  await persist({ ...current, result: 'private coding answer' })
  assert.equal(records.length, 5, 'unchanged states do not flood the log')
  assert.ok(!JSON.stringify(records).includes('private coding answer'))
})

test('an unconfirmed or failed persistence is never logged as an accepted transition', async () => {
  const records = []
  const persist = traceTaskPersistence(async () => { throw new Error('disk failure') }, () => null,
    (...args) => records.push(args))
  await assert.rejects(persist({ id: 'request', sessionId: 'session', status: 'queued' }), /disk failure/)
  assert.deepEqual(records, [])
})
