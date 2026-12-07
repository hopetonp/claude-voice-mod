import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { attachRealtimeVoice } from '../host/realtime-voice.js'

const flush = () => new Promise(resolve => setImmediate(resolve))

test('xAI dispatches completed argument events once and gives context-aware receipts', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const dispatched = [], sent = []
  let owner
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'xai',
    get: () => ({ key: 'key', model: 'model', voice: 'voice' }),
  }, {
    owed: () => [], states: () => [],
    async dispatch(id, { instruction }) {
      dispatched.push({ id, instruction })
      if (id === 'refused') throw new Error('not accepted')
      return { requestId: id }
    },
  }, () => {}, undefined, undefined, {
    userName: () => '',
    openChannel: async (settings, inbound) => {
      assert.match(settings.instructions, /call dispatch_coding_task and wait for its result before acknowledging/)
      owner = inbound
      return { send: async event => sent.push(event), close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  try {
    socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'xai' })))
    await flush()
    for (const [id, status, output] of [['cancelled', 'cancelled', []], ['accepted', undefined, []],
      ['refused', 'completed', [{ type: 'function_call', call_id: 'refused', name: 'dispatch_coding_task', arguments: '{"instruction":"Inspect files"}' }]]]) {
      if (status !== 'cancelled') await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: 'Check the plan' })
      await owner.receive({ type: 'response.function_call_arguments.done', response_id: id, call_id: id,
        name: 'dispatch_coding_task', arguments: '{"instruction":"Inspect files"}' })
      await owner.receive({ type: 'response.done', response: { id, status, output } })
      await flush()
    }
    assert.deepEqual(dispatched, [{ id: 'accepted', instruction: 'Check the plan' }, { id: 'refused', instruction: 'Check the plan' }])
    assert.deepEqual(sent.map(event => event.type), ['conversation.item.create', 'response.create',
      'conversation.item.create', 'response.create'])
    assert.match(sent[1].response.instructions, /acknowledgment that fits what the user asked/)
    assert.match(sent[1].response.instructions, /never mention a coding agent/)
    assert.match(sent[3].response.instructions, /could not confirm that their request started/)
  } finally { socket.close() }
})

test('optional realtime classifier advises the voice model before any coding dispatch', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sent = []
  let owner, offered
  let dispatches = 0
  const classify = async (_store, utterance) => {
    assert.equal(utterance, 'Read the README')
    return 'coding'
  }
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini', classifier: () => ({ enabled: true }),
    get: () => ({ key: 'test-key', model: 'test-model', voice: 'test-voice' }),
  }, {
    states: () => [], owed: () => [], async played() {},
    async dispatch() { dispatches++; return { requestId: 'unexpected' } },
  }, () => {}, async () => {}, () => [], {
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } }, classify,
    userName: () => '', openChannel: async (settings, inbound) => {
      offered = settings.tools
      owner = inbound
      return { send: async event => sent.push(event), close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  assert.ok(offered.some(tool => tool.name === 'classify_spoken_request'))
  await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'spoken-1', transcript: 'Read the README' })
  await owner.receive({ type: 'response.done', response: { id: 'route', status: 'completed', output: [
    { type: 'function_call', call_id: 'classifier-1', name: 'classify_spoken_request', arguments: '{}' },
    { type: 'function_call', call_id: 'premature-code', name: 'dispatch_coding_task', arguments: '{"instruction":"Read the README"}' },
  ] } })
  await flush()
  const result = sent.find(event => event.type === 'voice.tool-results')
  assert.ok(result)
  assert.equal(JSON.parse(result.items[0].output).route, 'coding')
  assert.equal(dispatches, 0, 'same-response dispatch must wait for classification advice')
  await owner.receive({ type: 'response.done', response: { id: 'after-route', status: 'completed', output: [
    { type: 'function_call', call_id: 'code-after-route', name: 'dispatch_coding_task',
      arguments: '{"instruction":"Read the README"}' },
  ] } })
  await flush()
  assert.equal(dispatches, 1, 'coding dispatch follows the classifier result')
  socket.close()
})

test('coding classification still dispatches when Gemini only speaks an acknowledgement', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sent = []
  const dispatches = []
  const routes = []
  let owner, live, owed = []
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini', classifier: () => ({ enabled: true }),
    get: () => ({ key: 'test-key', model: 'gemini-3.8-live-extended-thinking', voice: 'test-voice' }),
  }, {
    states: () => [], owed: () => owed,
    async dispatch(_id, input) { dispatches.push(input.instruction); return { requestId: 'coding-1' } },
  }, value => { live = value }, async () => {}, () => [], {
    classify: async () => 'coding',
    turns: { async open(id) { routes.push({ id, state: 'pending' }) },
      async settle(id, outcome) { routes.push({ id, ...outcome }) }, async close() {} },
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } },
    userName: () => '', openChannel: async (_settings, inbound) => {
      owner = inbound
      return { send: async event => sent.push(event), close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  await owner.receive({ type: 'input_audio_buffer.speech_started' })
  await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'spoken', transcript: 'Check the Git changes' })
  await owner.receive({ type: 'input_audio_buffer.speech_stopped' })
  await owner.receive({ type: 'response.done', response: { id: 'classify', status: 'completed', output: [
    { type: 'function_call', call_id: 'classifier-call', name: 'classify_spoken_request', arguments: '{}' },
  ] } })
  await flush()
  await owner.receive({ type: 'response.output_audio_transcript.done', response_id: 'ack', transcript: 'Let me check.' })
  await owner.receive({ type: 'response.done', response: { id: 'ack', status: 'completed', output: [] } })
  await owner.receive({ type: 'voice.interaction-status', status: 'IN_PROGRESS' })
  await flush()
  assert.deepEqual(dispatches, [], 'audio completion is not the end of Extended Thinking')
  await owner.receive({ type: 'voice.interaction-status', status: 'IDLE' })
  await flush()
  assert.deepEqual(dispatches, ['Check the Git changes'])
  assert.equal(routes.at(-1).state, 'coding')
  owed = [{ id: 'coding-1', playbackId: 1, status: 'complete', text: 'Two files changed.' }]
  await live.replayOwed()
  assert.ok(sent.some(event => event.type === 'conversation.item.create'), 'result uses the normal spoken reply path')
  socket.close()
})

test('a late Gemini coding tool call wins over the classified-request fallback', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner
  const dispatches = []
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini', classifier: () => ({ enabled: true }),
    get: () => ({ key: 'test-key', model: 'gemini-3.8-live-extended-thinking', voice: 'test-voice' }),
  }, {
    states: () => [], owed: () => [],
    async dispatch(_id, input) { dispatches.push(input.instruction); return { requestId: 'coding-2' } },
  }, () => {}, async () => {}, () => [], {
    classify: async () => 'coding',
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } },
    userName: () => '', openChannel: async (_settings, inbound) => {
      owner = inbound
      return { send: async () => {}, close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'spoken', transcript: 'Check the Git changes' })
  await owner.receive({ type: 'response.done', response: { id: 'classify', status: 'completed', output: [
    { type: 'function_call', call_id: 'classifier-call', name: 'classify_spoken_request', arguments: '{}' },
  ] } })
  await flush()
  await owner.receive({ type: 'response.output_audio_transcript.done', response_id: 'ack', transcript: 'Let me check.' })
  await owner.receive({ type: 'response.done', response: { id: 'ack', status: 'completed', output: [] } })
  await owner.receive({ type: 'voice.interaction-status', status: 'IN_PROGRESS' })
  await owner.receive({ type: 'response.done', response: { id: 'late-tool', status: 'completed', output: [
    { type: 'function_call', call_id: 'coding-call', name: 'dispatch_coding_task',
      arguments: '{"instruction":"Check the Git changes"}' },
  ] } })
  await flush()
  await owner.receive({ type: 'voice.interaction-status', status: 'IDLE' })
  await flush()
  assert.deepEqual(dispatches, ['Check the Git changes'])
  socket.close()
})

test('OpenAI Realtime delegates to Claude and marks the WebRTC result after playback', async () => {
  const socket = new EventEmitter()
  const outgoing = []
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = text => outgoing.push(JSON.parse(text))
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sendBrowser = event => socket.emit('message', Buffer.from(JSON.stringify(event)))
  const sentToComposer = []
  const captions = []
  let owner, connected
  let owed = []
  const dispatches = [], played = []
  const tasks = {
    states: () => dispatches.length ? [{ requestId: 'scoped-call', status: 'running' }] : [],
    async dispatch(id, args) { dispatches.push({ id, args }); return { requestId: 'scoped-call' } },
    owed: () => owed,
    async played(turn) { played.push(turn); owed = []; return true },
  }
  const store = {
    selectedProvider: () => 'openai',
    get: () => ({ key: 'test-key', model: 'test-model', voice: 'test-voice', responseDetail: 'concise',
      plainLanguageSummaries: true }),
  }
  const provider = { id: 'openai', toolResponseStartsResponse: false,
    webrtc: { connect: async () => ({ connection: {}, answer: 'test-answer', close: async () => {} }) } }
  attachRealtimeVoice(socket, store, tasks, live => { connected = live },
    async caption => { captions.push(caption) }, () => [], {
      providers: { openai: provider },
      transcriptionModels: async () => ['whisper-1'],
      userName: () => '', openChannel: async (_settings, inbound) => {
        owner = inbound
        return { send: async event => { sentToComposer.push(event) }, close: async () => {}, closed: new Promise(() => {}) }
      },
    })
  sendBrowser({ type: 'start', provider: 'openai', offer: 'test-offer' })
  await flush()
  assert.ok(outgoing.some(event => event.type === 'ready'))
  await owner.receive({ type: 'response.done', response: { id: 'tool', status: 'completed', output: [{
    type: 'function_call', call_id: 'call-1', name: 'dispatch_coding_task', arguments: '{"instruction":"Inspect the README"}',
  }] } })
  await flush()
  assert.deepEqual(dispatches, [{ id: 'call-1', args: { instruction: 'Inspect the README' } }])
  assert.ok(sentToComposer.some(event => event.type === 'conversation.item.create'
    && event.item.type === 'function_call_output'))
  await owner.receive({ type: 'response.created', response: { id: 'ack' } })
  await owner.receive({ type: 'response.done', response: { id: 'ack', status: 'completed', output: [] } })
  assert.equal(await connected.milestone('I am checking the README.', () => true), true)
  assert.ok(sentToComposer.some(event => event.type === 'conversation.item.create'
    && event.item.content?.[0]?.text?.includes('I am checking the README.')))
  await owner.receive({ type: 'response.created', response: { id: 'milestone' } })
  await owner.receive({ type: 'response.done', response: { id: 'milestone', status: 'completed', output: [{
    type: 'function_call', call_id: 'unexpected', name: 'dispatch_coding_task',
    arguments: '{"instruction":"Do not dispatch this"}',
  }] } })
  sendBrowser({ type: 'voice.playback-idle', responseId: 'milestone' })
  await flush()
  assert.equal(dispatches.length, 1, 'a milestone reply must not dispatch another coding task')
  owed = [{ playbackId: 7, id: 'scoped-call', status: 'complete', text: 'The README title is Claude Voice Mod.' }]
  await connected.replayOwed()
  assert.ok(sentToComposer.some(event => event.type === 'conversation.item.create'
    && event.item.content?.[0]?.text?.includes('Claude Voice Mod')))
  assert.match(sentToComposer.at(-1).response.instructions, /When speaking coding results, use simple everyday language/)
  await owner.receive({ type: 'response.created', response: { id: 'result' } })
  // WebRTC playback emits a buffer-start event, not audio deltas on the sideband.
  await owner.receive({ type: 'output_audio_buffer.started', response_id: 'result' })
  await owner.receive({ type: 'response.output_audio_transcript.done', response_id: 'result', transcript: 'Done.' })
  await owner.receive({ type: 'response.done', response: { id: 'result', status: 'completed', output: [{ type: 'message' }] } })
  sendBrowser({ type: 'voice.playback-caption', responseId: 'result', length: 5, final: true, interrupted: false })
  sendBrowser({ type: 'voice.playback-idle', responseId: 'result' })
  await flush()
  assert.deepEqual(played, [7])
  assert.ok(captions.some(row => row.role === 'assistant' && row.text === 'Done.'))
  socket.close()
})

test('Gemini tool results use Composer automatic response scheduling', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sent = []
  let owner
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini',
    get: () => ({ key: 'test-key', model: 'test-model', voice: 'test-voice' }),
  }, {
    states: () => [], owed: () => [], async played() {},
    async dispatch() { return { requestId: 'scoped-gemini' } },
  }, () => {}, async () => {}, () => [], {
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } },
    userName: () => '', openChannel: async (_settings, inbound) => {
      owner = inbound
      return { send: async event => sent.push(event), close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  await owner.receive({ type: 'response.done', response: { id: 'gemini-tool', status: 'completed', output: [{
    type: 'function_call', call_id: 'gemini-call', name: 'dispatch_coding_task', arguments: '{"instruction":"Inspect code"}',
  }] } })
  await flush()
  assert.equal(sent.filter(event => event.type === 'voice.tool-results').length, 1)
  assert.equal(sent.filter(event => event.type === 'response.create').length, 0)
  socket.close()
})

test('Gemini Extended Thinking waits for the coding result before continuing its tool call', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sent = []
  let owner, live
  let owed = []
  const played = []
  const turns = []
  const captions = []
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini',
    get: () => ({ key: 'test-key', model: 'gemini-3.8-live-extended-thinking', voice: 'test-voice' }),
  }, {
    states: () => [], owed: () => owed, async played(id) { played.push(id) },
    async dispatch() { return { requestId: 'scoped-gemini' } },
  }, value => { live = value }, async row => { captions.push(row) }, () => [], {
    turns: { async open(id, at) { turns.push({ id, at }) }, async settle(id, outcome) { turns.push({ id, outcome }) }, async close() {} },
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } },
    userName: () => '', openChannel: async (_settings, inbound) => {
      owner = inbound
      return { send: async event => sent.push(event), close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  await owner.receive({ type: 'input_audio_buffer.speech_started' })
  await owner.receive({ type: 'input_audio_buffer.speech_stopped' })
  await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'gemini-input-1', transcript: 'Inspect code' })
  assert.ok(captions[0].at <= turns[0].at, 'a late transcript belongs to the open spoken turn')
  await owner.receive({ type: 'response.done', response: { id: 'gemini-tool', status: 'completed', output: [{
    type: 'function_call', call_id: 'gemini-call', name: 'dispatch_coding_task', arguments: '{"instruction":"Inspect code"}',
  }] } })
  await flush()
  assert.equal(turns.length, 2)
  assert.deepEqual(turns[1], { id: turns[0].id, outcome: { state: 'coding', requestId: 'scoped-gemini', mode: 'dispatch' } })
  assert.equal(sent.filter(event => event.type === 'voice.tool-results').length, 0)
  owed = [{ id: 'scoped-gemini', playbackId: 1, status: 'complete', text: 'The file exists.' }]
  await live.replayOwed()
  const result = sent.find(event => event.type === 'voice.tool-results')
  assert.equal(result.items[0].call_id, 'gemini-call')
  assert.equal(JSON.parse(result.items[0].output).text, 'The file exists.')
  assert.equal(sent.filter(event => event.type === 'response.create').length, 0)
  await owner.receive({ type: 'response.created', response: { id: 'final-voice' } })
  await owner.receive({ type: 'response.output_audio.delta', response_id: 'final-voice', delta: 'audio' })
  await owner.receive({ type: 'response.done', response: { id: 'final-voice', status: 'completed', output: [{ type: 'message' }] } })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'voice.playback-caption', responseId: 'final-voice', final: true })))
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'voice.playback-idle', responseId: 'final-voice' })))
  await flush()
  assert.deepEqual(played, [1])
  socket.close()
})

test('Gemini speech with an empty response output settles a voice-only turn', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner
  const turns = []
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini',
    get: () => ({ key: 'test-key', model: 'gemini-3.8-live-extended-thinking', voice: 'test-voice' }),
  }, { states: () => [], owed: () => [], async dispatch() { return { requestId: 'second-request' } } },
  () => {}, async () => {}, () => [], {
    turns: { async open(id) { turns.push({ id, state: 'pending' }) }, async settle(id, outcome) { turns.push({ id, state: outcome.state }) }, async close() {} },
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } },
    userName: () => '', openChannel: async (_settings, inbound) => {
      owner = inbound
      return { send: async () => {}, close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  await owner.receive({ type: 'input_audio_buffer.speech_started' })
  await owner.receive({ type: 'input_audio_buffer.speech_stopped' })
  await owner.receive({ type: 'response.output_audio_transcript.done', response_id: 'voice-reply', transcript: 'You are welcome.' })
  await owner.receive({ type: 'response.done', response: { id: 'voice-reply', status: 'completed', output: [] } })
  await owner.receive({ type: 'voice.interaction-status', status: 'IDLE' })
  await owner.receive({ type: 'input_audio_buffer.speech_started' })
  await owner.receive({ type: 'input_audio_buffer.speech_stopped' })
  await owner.receive({ type: 'response.done', response: { id: 'coding-reply', status: 'completed', output: [{
    type: 'function_call', call_id: 'coding-call', name: 'dispatch_coding_task', arguments: '{"instruction":"Inspect code"}',
  }] } })
  await flush()
  assert.deepEqual(turns.map(turn => turn.state), ['pending', 'voice', 'pending', 'coding'])
  assert.equal(turns[1].id, turns[0].id)
  assert.equal(turns[3].id, turns[2].id, 'the coding route belongs to the second utterance')
  socket.close()
})

test('spoken end closes voice without dispatching or stopping Claude work', async () => {
  const socket = new EventEmitter()
  const outgoing = []
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = text => outgoing.push(JSON.parse(text))
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner, dispatches = 0
  const tasks = {
    states: () => [], owed: () => [], async played() {},
    async dispatch() { dispatches++; throw new Error('Unexpected coding request') },
  }
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'xai',
    get: () => ({ key: 'test-key', model: 'test-model', voice: 'test-voice', endConversationEnabled: true }),
  }, tasks, () => {}, async () => {}, () => [], {
    providers: { xai: { id: 'xai', toolResponseStartsResponse: false } },
    userName: () => '', openChannel: async (settings, inbound) => {
      owner = inbound
      assert.ok(settings.tools.some(tool => tool.name === 'end_conversation'))
      return { send: async () => {}, close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'xai' })))
  await flush()
  await owner.receive({ type: 'response.done', response: { id: 'goodbye', status: 'completed', output: [{
    type: 'function_call', call_id: 'end-1', name: 'end_conversation', arguments: '{ }',
  }] } })
  assert.equal(outgoing.filter(event => event.type === 'voice.conversation-ended').length, 1)
  assert.equal(dispatches, 0)
  socket.close()
})

test('a playback caption for an ordinary reply stays in the host and keeps the voice session open', async () => {
  const socket = new EventEmitter()
  const outgoing = []
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = text => outgoing.push(JSON.parse(text))
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sendBrowser = event => socket.emit('message', Buffer.from(JSON.stringify(event)))
  const sentToComposer = []
  let owner
  const tasks = { states: () => [], async dispatch() { return {} }, owed: () => [], async played() { return true } }
  const store = { selectedProvider: () => 'xai', get: () => ({ key: 'k', model: 'm', voice: 'v', responseDetail: 'concise' }) }
  attachRealtimeVoice(socket, store, tasks, () => {}, async () => {}, () => [], {
    providers: { xai: { id: 'xai', toolResponseStartsResponse: true } },
    transcriptionModels: async () => [],
    userName: () => '', openChannel: async (_settings, inbound) => {
      owner = inbound
      // Like Composer's provider channels, an unknown page event is not a provider command.
      return { send: async event => {
        if (String(event.type).startsWith('voice.playback')) throw new Error(`Unsupported command ${event.type}`)
        sentToComposer.push(event)
      }, close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  sendBrowser({ type: 'start', provider: 'xai' })
  await flush()
  await owner.receive({ type: 'response.created', response: { id: 'answer' } })
  sendBrowser({ type: 'voice.playback-caption', responseId: 'answer', length: 3, final: false, interrupted: false })
  await flush()
  assert.ok(!sentToComposer.some(event => event.type === 'voice.playback-caption'), 'the caption is not a provider command')
  assert.ok(!outgoing.some(event => event.type === 'voice.error'), 'the session reports no error')
  assert.equal(socket.readyState, WebSocket.OPEN, 'the voice session stays open')
  socket.close()
})

test("the realtime path hands Claude the user's latest spoken line, not the model's rewrite", async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner
  const dispatched = []
  const tasks = { states: () => [], owed: () => [], async played() { return true },
    async dispatch(_id, args) { dispatched.push(args.instruction); return { requestId: 'r1' } } }
  const store = { selectedProvider: () => 'xai', get: () => ({ key: 'k', model: 'm', voice: 'v', responseDetail: 'concise' }) }
  attachRealtimeVoice(socket, store, tasks, () => {}, async () => {}, () => [], {
    providers: { xai: { id: 'xai', toolResponseStartsResponse: true } },
    transcriptionModels: async () => [],
    userName: () => '', openChannel: async (_settings, inbound) => { owner = inbound; return { send: async () => {}, close: async () => {}, closed: new Promise(() => {}) } },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'xai' })))
  await flush()
  await owner.receive({ type: 'conversation.item.input_audio_transcription.updated', item_id: 'u1', transcript: 'Can you check why the bubble splits?' })
  await owner.receive({ type: 'response.done', response: { id: 'tool', status: 'completed', output: [{
    type: 'function_call', call_id: 'call-1', name: 'dispatch_coding_task', arguments: '{"instruction":"User reports that bubbles split."}',
  }] } })
  await flush(); await flush()
  assert.deepEqual(dispatched, ['Can you check why the bubble splits?'])
  socket.close()
})

// A xAI session wired to a recording task ledger; returns what Claude was handed.
async function spokenHarness() {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner
  const dispatched = []
  const tasks = { states: () => [], owed: () => [], async played() { return true },
    async dispatch(_id, args) { dispatched.push(args.instruction); return { requestId: 'r1' } } }
  const store = { selectedProvider: () => 'xai', get: () => ({ key: 'k', model: 'm', voice: 'v', responseDetail: 'concise' }) }
  attachRealtimeVoice(socket, store, tasks, () => {}, async () => {}, () => [], {
    providers: { xai: { id: 'xai', toolResponseStartsResponse: true } },
    transcriptionModels: async () => [],
    userName: () => '', openChannel: async (_settings, inbound) => { owner = inbound; return { send: async () => {}, close: async () => {}, closed: new Promise(() => {}) } },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'xai' })))
  await flush()
  const said = (id, transcript) => owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript })
  const started = id => owner.receive({ type: 'input_audio_buffer.speech_started', item_id: id })
  const answered = async id => {
    await owner.receive({ type: 'response.created', response: { id } })
    await owner.receive({ type: 'response.done', response: { id, status: 'completed', output: [{ type: 'message' }] } })
  }
  const dispatch = async (id, instruction) => {
    await owner.receive({ type: 'response.done', response: { id, status: 'completed', output: [{
      type: 'function_call', call_id: `call-${id}`, name: 'dispatch_coding_task', arguments: JSON.stringify({ instruction }),
    }] } })
    await flush(); await flush()
  }
  return { socket, dispatched, said, started, answered, dispatch }
}

test('a conversation turn the voice answered is not handed to Claude with the next dispatch', async () => {
  const { socket, dispatched, said, started, answered, dispatch } = await spokenHarness()
  await started('u1'); await said('u1', 'How are you today?')
  await answered('chat')
  await started('u2'); await said('u2', 'Fix the bug in the parser.')
  await dispatch('tool', 'User wants the parser fixed.')
  assert.deepEqual(dispatched, ['Fix the bug in the parser.'])
  socket.close()
})

test('a transcript that arrives after the voice answered that item is not handed over later', async () => {
  const { socket, dispatched, said, started, answered, dispatch } = await spokenHarness()
  await started('u1')
  await answered('chat')
  await said('u1', 'How are you today?')
  await started('u2')
  await dispatch('tool', 'User wants the parser fixed.')
  assert.deepEqual(dispatched, ['User wants the parser fixed.'])
  socket.close()
})

test('two items in one turn are joined in order', async () => {
  const { socket, dispatched, said, started, dispatch } = await spokenHarness()
  await started('u1'); await started('u2')
  await said('u2', 'the README title.')
  await said('u1', 'Please read')
  await dispatch('tool', 'Read the README.')
  assert.deepEqual(dispatched, ['Please read the README title.'])
  socket.close()
})

test('a reply that says a word and hands work over still hands Claude the user\'s words', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner
  const dispatched = []
  const tasks = { states: () => [], owed: () => [], async played() { return true },
    async dispatch(_id, args) { dispatched.push(args.instruction); return { requestId: 'r1' } } }
  const store = { selectedProvider: () => 'xai', get: () => ({ key: 'k', model: 'm', voice: 'v', responseDetail: 'concise' }) }
  attachRealtimeVoice(socket, store, tasks, () => {}, async () => {}, () => [], {
    providers: { xai: { id: 'xai', toolResponseStartsResponse: true } },
    transcriptionModels: async () => [],
    userName: () => '', openChannel: async (_settings, inbound) => { owner = inbound; return { send: async () => {}, close: async () => {}, closed: new Promise(() => {}) } },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'xai' })))
  await flush()
  await owner.receive({ type: 'conversation.item.input_audio_transcription.updated', item_id: 'u1', transcript: 'Please fix the split bubbles.' })
  await owner.receive({ type: 'response.done', response: { id: 'say-and-call', status: 'completed', output: [
    { type: 'message' },
    { type: 'function_call', call_id: 'call-1', name: 'dispatch_coding_task', arguments: '{"instruction":"User wants bubbles fixed."}' },
  ] } })
  await flush(); await flush()
  assert.deepEqual(dispatched, ['Please fix the split bubbles.'])
  socket.close()
})

test('another session finishing is mentioned as a heads-up, without its result', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN
  socket.bufferedAmount = 0
  socket.send = () => {}
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  const sentToComposer = []
  let connected
  const tasks = { states: () => [], async dispatch() { throw new Error('unexpected') }, owed: () => [], async played() { return true } }
  const store = {
    selectedProvider: () => 'openai',
    get: () => ({ key: 'test-key', model: 'test-model', voice: 'test-voice', responseDetail: 'concise' }),
  }
  const provider = { id: 'openai', toolResponseStartsResponse: false,
    webrtc: { connect: async () => ({ connection: {}, answer: 'test-answer', close: async () => {} }) } }
  attachRealtimeVoice(socket, store, tasks, live => { connected = live }, async () => {}, () => [], {
    providers: { openai: provider },
    transcriptionModels: async () => ['whisper-1'],
    userName: () => '', openChannel: async () => ({ send: async event => { sentToComposer.push(event) }, close: async () => {}, closed: new Promise(() => {}) }),
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'openai', offer: 'test-offer' })))
  await flush()
  assert.equal(await connected.notice('By the way, the work in the chopitup session is finished.'), true)
  await flush()
  const item = sentToComposer.find(event => event.type === 'conversation.item.create')
  assert.match(item.item.content[0].text, /chopitup session is finished/)
  const reply = sentToComposer.find(event => event.type === 'response.create')
  assert.match(reply.response.instructions, /do not describe, guess or offer to read its result/)
})


test('optional background filtering silences ignored realtime turns and accepts the next request', async () => {
  const socket = new EventEmitter()
  socket.readyState = WebSocket.OPEN; socket.bufferedAmount = 0
  const browser = [], sent = [], captions = []
  socket.send = data => browser.push(JSON.parse(data))
  socket.close = () => { socket.readyState = WebSocket.CLOSED; socket.emit('close') }
  let owner, dispatches = 0, route = 'ignore', offered
  attachRealtimeVoice(socket, {
    selectedProvider: () => 'gemini', classifier: () => ({ enabled: true, ignoreUnaddressedSpeech: true }),
    get: () => ({ key: 'fixture', model: 'fixture', voice: 'fixture', endConversationEnabled: true }),
  }, { states: () => [], owed: () => [], async played() {}, async dispatch() { dispatches++; return { requestId: 'task' } } },
  () => {}, async event => captions.push(event), () => [], {
    providers: { gemini: { id: 'gemini', toolResponseStartsResponse: true } }, classify: async () => route,
    userName: () => '', openChannel: async (settings, inbound) => {
      offered = settings; owner = inbound
      return { send: async event => sent.push(event), close: async () => {}, closed: new Promise(() => {}) }
    },
  })
  socket.emit('message', Buffer.from(JSON.stringify({ type: 'start', provider: 'gemini' })))
  await flush()
  assert.match(offered.instructions, /Remain silent until classification returns/)
  await owner.receive({ type: 'input_audio_buffer.speech_started', item_id: 'background' })
  await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'background', transcript: 'Pass the salt, John' })
  await owner.receive({ type: 'response.done', response: { id: 'classify', status: 'completed', output: [
    { type: 'function_call', call_id: 'classify-background', name: 'classify_spoken_request', arguments: '{}' },
    { type: 'function_call', call_id: 'premature-end', name: 'end_conversation', arguments: '{}' },
    { type: 'function_call', call_id: 'premature', name: 'dispatch_coding_task', arguments: '{"instruction":"Pass the salt"}' },
  ] } })
  await flush()
  assert.equal(dispatches, 0)
  assert.ok(!browser.some(event => event.type === 'voice.conversation-ended'))
  const results = sent.find(event => event.type === 'voice.tool-results')
  assert.ok(results.items.every(item => item.scheduling === 'SILENT'))
  assert.equal(JSON.parse(results.items[0].output).route, 'ignore')
  await owner.receive({ type: 'response.created', response: { id: 'ignored-continuation' } })
  await owner.receive({ type: 'response.output_audio.delta', response_id: 'ignored-continuation', delta: 'AAAA' })
  await owner.receive({ type: 'response.output_audio_transcript.done', response_id: 'ignored-continuation', transcript: 'Should never be heard' })
  await owner.receive({ type: 'response.done', response: { id: 'ignored-continuation', output: [] } })
  assert.ok(!browser.some(event => event.response_id === 'ignored-continuation'))
  assert.ok(!captions.some(event => event.text === 'Should never be heard'))
  route = 'voice'
  await owner.receive({ type: 'input_audio_buffer.speech_started', item_id: 'next' })
  await owner.receive({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'next', transcript: 'Tell me a joke' })
  await owner.receive({ type: 'response.done', response: { id: 'next-classify', output: [
    { type: 'function_call', call_id: 'classify-next', name: 'classify_spoken_request', arguments: '{}' },
  ] } })
  await flush()
  await owner.receive({ type: 'response.output_audio.delta', response_id: 'next-reply', delta: 'AAAA' })
  assert.ok(browser.some(event => event.response_id === 'next-reply'))
  assert.equal(dispatches, 0)
  socket.close()
})
