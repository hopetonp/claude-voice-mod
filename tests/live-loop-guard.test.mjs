import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { LiveDelegation } from '@voicemesh/composer'
import { createLiveBackchannelGuard, createLiveLoopGuard, silenceMissingTranscript } from '../host/live-loop-guard.js'
import { attachVoice } from '../host/voice-server.js'

const sentence = 'The coding agent finished the requested changes and verified the installation.'

test('stops a repeated coding result even when other sentences separate its repetitions', () => {
  const guard = createLiveLoopGuard()
  assert.equal(guard.observe('assistant', `${sentence} First detail is here.`), false)
  assert.equal(guard.observe('assistant', `${sentence} Another detail follows.`), false)
  assert.equal(guard.observe('assistant', sentence), true)
})

test('detects unpunctuated repetition across split words and whitespace-only fragments', () => {
  const guard = createLiveLoopGuard()
  const phrase = 'the coding agent finished the requested changes and verified the installation '
  let blocked = false
  for (const char of phrase.repeat(3)) blocked ||= guard.observe('assistant', char)
  assert.equal(blocked, true)
})

test('a fresh user request permits a legitimate repeat of the earlier answer', () => {
  const guard = createLiveLoopGuard()
  for (let i = 0; i < 8; i++) {
    assert.equal(guard.observe('user', 'Please say that again'), false)
    assert.equal(guard.observe('assistant', sentence), false)
  }
})

test('allows normal long output, short emphasis, and two copies without a timer', () => {
  const guard = createLiveLoopGuard()
  assert.equal(guard.observe('assistant', 'Yes. Yes. Yes. '), false)
  for (let i = 0; i < 1500; i++) {
    assert.equal(guard.observe('assistant', `Result number ${i} changes a different file and has its own unique outcome. `), false)
  }
  assert.equal(guard.observe('assistant', sentence.repeat(2)), false)
})

test('an empty user fragment cannot reset a repeating answer', () => {
  const guard = createLiveLoopGuard()
  assert.equal(guard.observe('assistant', sentence.repeat(2)), false)
  assert.equal(guard.observe('user', ' '), false)
  assert.equal(guard.observe('assistant', sentence), true)
})

test('stops looping listening sounds when disallowed without discarding brief acknowledgments', () => {
  const guard = createLiveBackchannelGuard()
  assert.equal(guard.observe('assistant', 'Mm-hmm. I found the issue.', false), false)
  assert.equal(guard.observe('assistant', 'Mm-hmm. Mm-hmm. Mm-hmm.', true), false)
  assert.equal(guard.observe('assistant', 'Mm-', false), false)
  assert.equal(guard.observe('assistant', 'hmm. Mm-hmm.', false), false)
  assert.equal(guard.observe('assistant', 'Mm.', false), true)
  assert.equal(guard.observe('assistant', 'The tests passed.', false), false)
})

test('repeated delegations without user speech produce only silent notes; fresh speech still dispatches', async () => {
  const sent = [], dispatched = []
  const lifetime = new AbortController()
  const tasks = { states: () => [], steer: async () => {},
    dispatch: async (id, input) => { dispatched.push(input.instruction); return { requestId: id } } }
  const missingTranscript = 'Please repeat your question.'
  const send = silenceMissingTranscript(async (message, eligible) => { if (eligible()) sent.push(message); return true }, missingTranscript)
  const live = new LiveDelegation(tasks, { recordTranscript: async () => {} }, send, lifetime.signal, 4096,
    () => assert.fail('unexpected delivery failure'), { request: lines => lines.at(-1).text,
      missingTranscript, accepted: 'Accepted', rejected: 'Rejected', result: () => ({ context: '', speech: '' }) },
    { waitMs: 10, quietMs: 2 })
  try {
    for (let i = 1; i <= 4; i++) {
      live.delegate({ type: 'voice.live-delegation', id: `d${i}`, offset: i * 100 })
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    assert.equal(sent.length, 4)
    assert.ok(sent.every(message => message.type === 'session.thinking.append'))
    assert.deepEqual(dispatched, [])
    await live.transcript({ type: 'voice.live-transcript', event_id: 'u1', role: 'user',
      delta: 'Read the README', start_ms: 450, end_ms: 490 })
    live.delegate({ type: 'voice.live-delegation', id: 'd5', offset: 500 })
    await new Promise(resolve => setTimeout(resolve, 25))
    assert.deepEqual(dispatched, ['Read the README'])
    assert.ok(sent.some(message => message.content === 'Accepted'))
  } finally { await live.close() }
})

test('GPT Live silences backchannel loops in place and preserves the existing full-reply loop guard', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  const sent = [], captions = [], providerCommands = []
  socket.send = message => sent.push(JSON.parse(message))
  socket.close = () => {
    if (socket.readyState === WebSocket.CLOSED) return
    socket.readyState = WebSocket.CLOSED; socket.emit('close')
  }
  let inbound, peerClosed = 0, channelClosed = 0, played = 0, cancelled = 0
  const tasks = { states: () => [{ requestId: 'running', status: 'running' }], owed: () => [],
    played: async () => { played++ }, stop: async () => { cancelled++ } }
  attachVoice(socket, {
    selectedProvider: () => 'openai-live', classifier: () => ({ enabled: false }),
    get: () => ({ key: 'test-key', model: 'test-model', voice: 'test-voice' }),
  }, tasks, () => {}, async caption => { captions.push(caption) }, () => [], undefined, {
    userName: () => '',
    provider: { webrtc: { connect: async () => ({ answer: 'test-answer', connection: {}, close: async () => { peerClosed++ } }) } },
    openChannel: async (_settings, owner) => {
      inbound = owner
      return { sendWhen: async (message, eligible) => {
        if (!eligible()) return false
        providerCommands.push(message)
        return true
      }, close: async () => { channelClosed++ }, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'openai-live', offer: 'test-offer' })))
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(sent.some(message => message.type === 'ready'))
  const fragment = (id, role, delta, start) => inbound.receive({ type: 'voice.live-transcript',
    event_id: id, role, delta, start_ms: start, end_ms: start + 90 })
  await fragment('filler-1', 'assistant', 'Mm-hmm. Mm-hmm. Mm-hmm.', 0)
  await fragment('filler-2', 'assistant', ' Mm-hmm.', 100)
  assert.equal(socket.readyState, WebSocket.OPEN)
  assert.equal(peerClosed, 0)
  assert.equal(channelClosed, 0)
  assert.deepEqual(providerCommands.map(message => message.type), ['session.instructions.append'])
  assert.deepEqual(sent.filter(message => message.type === 'voice.live-backchannel-suppressed').map(message => message.suppressed), [true])
  await fragment('substantive', 'assistant', 'The tests passed.', 200)
  assert.deepEqual(sent.filter(message => message.type === 'voice.live-backchannel-suppressed').map(message => message.suppressed), [true, false])
  await fragment('user', 'user', 'What about the README?', 300)
  for (let i = 0; i < 3; i++) await inbound.receive({ type: 'voice.live-transcript', event_id: `a${i}`,
    role: 'assistant', delta: sentence, start_ms: 400 + i * 100, end_ms: 490 + i * 100 })
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(sent.some(message => message.type === 'voice.error' && /Repeated voice output/.test(message.message)))
  assert.equal(peerClosed, 1)
  assert.equal(channelClosed, 1)
  assert.equal(socket.readyState, WebSocket.CLOSED)
  assert.equal(played, 0, 'interrupted results must not be marked heard')
  assert.equal(cancelled, 0, 'stopping voice must not stop coding')
})
