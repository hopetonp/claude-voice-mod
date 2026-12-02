import assert from 'node:assert/strict'
import test from 'node:test'

test('one tooltip dismisses on click and never retargets from Resume to another control', async () => {
  const { register } = await import('../controls-plugin/hooks/register.js?live-hover')
  const handlers = new Map()
  register((name, options, handler) => handlers.set(name, handler ?? options))
  let poll, renders = 0, stateReads = 0, taskReads = 0
  const timers = []
  let phase = 'listening'
  let transcript = ''
  let voiceDisplay = { multiline: false, maxLines: 8 }
  let drawnNodes = []
  const $ = {
    env: { get: async () => '/tmp' },
    fs: { read: async () => JSON.stringify({ url: 'http://127.0.0.1:1234', token: 'test' }) },
    session: { id: async () => 'hover-session', cwd: async () => '/tmp' },
    command: { register: async () => {} },
    store: { get: async () => [], set: async () => {} },
    clock: {
      every(_ms, callback) { poll = callback },
      after(ms, callback) { const timer = { ms, callback, cancelled: false }; timers.push(timer); return { cancel() { timer.cancelled = true } } },
    },
    ui: {
      invalidate() { renders++ },
      resolve() { return Object.fromEntries(['Box', 'Button', 'Client', 'Svg', 'Text'].map(type =>
        [type, props => ({ type, props, children: props.children ?? [] })])) },
    },
    http: { fetch: async url => {
      const path = new URL(url).pathname
      if (path === '/api/state') stateReads++
      else taskReads++
      return { ok: true, text: JSON.stringify(path === '/api/state'
        ? { phase, transcript, voiceDisplay, mediaConnected: true, voiceConfigured: true,
            selectedSession: 'hover-session', captionRevision: 0, inputLevels: [stateReads], activeSeconds: stateReads }
        : path === '/api/captions' ? { revision: 0, rows: [] } : { task: null }) }
    } },
  }
  const settle = async () => { await new Promise(setImmediate); await new Promise(setImmediate) }
  const hover = (element, hovered) => handlers.get('ui.message')($,
    { element, data: { hoverOnly: true, hovered } }, async () => {})
  await handlers.get('session.start')($, {}, async () => {})
  await settle()
  const reads = stateReads, tasks = taskReads
  await hover('voice-icon-settings', true)
  let before = renders
  const drawing = async (hovered, expectedHint) => {
    const tree = await handlers.get('ui.render')($, { surface: 'desktop', props: {} }, async () => null)
    const nodes = []
    const walk = node => {
      if (!node || typeof node !== 'object') return
      nodes.push(node)
      for (const child of node.children ?? []) walk(child)
    }
    walk(tree)
    drawnNodes = nodes
    const popovers = nodes.filter(node => node.type === 'Box' && node.props.position === 'absolute'
      && node.props.display === 'none' && node.props.hover?.display === 'flex' && !node.props.hover.scope)
    assert.ok(popovers.length <= 1, 'native popovers must never stack')
    if (hovered) assert.equal(popovers.length, 1)
    if (expectedHint && hovered) assert.equal(popovers[0].children[0].children[0], expectedHint)
    const anchor = nodes.find(node => node.props.key === 'voice-tooltip-anchor')
    assert.ok(anchor)
    const row = anchor.children[0]
    assert.equal(anchor.props.marginLeft + row.props.marginLeft, 0, 'moving the anchor must not move the buttons')
    const settingsIcon = nodes.find(node => node.props.key === 'voice-control-settings').children[0].props.source
    const toggleIcon = nodes.find(node => node.props.key === 'voice-toggle-seat').children[0].props.source
    assert.equal(settingsIcon.includes('fill="#e5e4df"'), hovered === 'settings', 'settings hover background follows the active control')
    assert.equal(toggleIcon.includes('fill="#315ee8"'), hovered === 'toggle', 'toggle hover background follows the active control')
    return anchor.props.marginLeft
  }
  const settingsOffset = await drawing('settings')
  for (let i = 0; i < 3; i++) { poll(); await settle() }
  assert.equal(renders, before, 'audio levels and orb animation must not replace hovered anchors')
  assert.ok(stateReads > reads && taskReads > tasks, 'voice and coding bridge polling must continue')
  await hover('voice-icon-settings', false)
  await hover('voice-toggle', true)
  assert.equal(renders, before + 1, 'switching controls updates the one popup')
  before = renders
  assert.ok(await drawing('toggle') > settingsOffset, 'the tooltip must move right from Settings to the toggle')
  poll(); await settle()
  assert.equal(renders, before)
  await hover('voice-toggle', false)
  poll(); await settle()
  assert.equal(renders, before, 'native dismissal must finish before replacing the anchor')
  timers.at(-1).callback()
  poll(); await settle()
  assert.ok(renders > before + 1, 'live animation resumes after dismissal')
  for (const multiline of [false, true]) {
    voiceDisplay = { multiline, maxLines: 8 }
    await hover('voice-icon-settings', true)
    const held = renders
    transcript = multiline ? 'My words stream in multiple lines' : 'My words stream immediately'
    poll(); await settle()
    assert.ok(renders > held, 'new speech must render even while a tooltip is hovered')
    await drawing('settings')
    assert.ok(drawnNodes.some(node => node.type === 'Text' && node.children.includes(transcript)))
    await hover('voice-icon-settings', false)
    const leaving = renders
    transcript += ' as I continue'
    poll(); await settle()
    assert.ok(renders > leaving, 'tooltip dismissal must not hold back new speech')
    timers.at(-1).callback()
  }
  voiceDisplay = { multiline: false, maxLines: 8 }
  phase = 'standby'
  poll(); await settle()
  await hover('voice-icon-resume', true)
  await drawing('resume', 'Resume voice')
  await handlers.get('ui.message')($,
    { element: 'voice-icon-resume', surface: 'desktop', data: { action: 'resume' } }, async () => {})
  await drawing(undefined)
  const popupCount = () => drawnNodes.filter(node => node.props.display === 'none' && node.props.hover?.display === 'flex').length
  assert.equal(popupCount(), 0, 'a tap removes the popup before Resume disappears')
  await hover('voice-icon-resume', true)
  await drawing(undefined)
  assert.equal(popupCount(), 0, 'a stale hover must not reopen the dismissed popup')
  assert.equal(drawnNodes.some(node => node.props.key === 'voice-control-resume'), false)
  phase = 'listening'
  poll(); await settle()
  await drawing(undefined)
  await hover('voice-icon-resume', false)
  await hover('voice-icon-settings', true)
  await drawing('settings', 'Voice settings')
  await hover('voice-icon-settings', false)
  timers.at(-1).callback()
  phase = 'idle'
  poll(); await settle()
  await hover('voice-toggle', true)
  await drawing('toggle', 'Start voice')
  await handlers.get('ui.message')($,
    { element: 'voice-toggle', surface: 'desktop', data: { action: 'toggle' } }, async () => {})
  await drawing(undefined, 'Stop voice')
  const connectingRenders = renders
  phase = 'connecting'
  for (let i = 0; i < 3; i++) { poll(); await settle() }
  assert.equal(renders, connectingRenders, 'connecting animation must not restart on audio-level redraws')
  phase = 'listening'
  poll(); await settle()
  assert.ok(renders > connectingRenders, 'connection completion must still redraw')
  await drawing(undefined, 'Stop voice')
  voiceDisplay = { multiline: true, maxLines: 8 }
  transcript = 'This caption takes two estimated rows but must not reserve an empty line above its text while it grows.'
  poll(); await settle()
  await drawing(undefined)
  const growing = drawnNodes.find(node => node.props.key === 'voice-multiline-message')
  assert.equal(growing.props.height, undefined, 'short captions must use their actual wrapped height')
  assert.equal(growing.props.marginTop, undefined, 'the message must not add a blank row above the text')
  const divider = drawnNodes.find(node => node.props.key === 'voice-message-divider')
  assert.ok(divider.props.height < 0.1, 'the separator must be a thin line rather than a text row')
  assert.equal(divider.props.backgroundColor, '#00000014')
  voiceDisplay = { multiline: false, maxLines: 8 }
  transcript = Array.from({ length: 12 }, (_, i) => `Voice message line ${i + 1}`).join('\n')
  poll(); await settle()
  await drawing(undefined)
  assert.equal(drawnNodes.some(node => node.props.key === 'voice-multiline-message'), false, 'an explicit single-line choice keeps the compact layout')
  voiceDisplay = { multiline: true, maxLines: 8 }
  poll(); await settle()
  await drawing(undefined)
  let message = drawnNodes.find(node => node.props.key === 'voice-multiline-message')
  assert.equal(message.props.height, 8)
  assert.equal(message.props.justifyContent, 'flex-end', 'the newest wrapped lines stay visible')
  assert.equal(message.children[0].props.flexShrink, 0)
  assert.ok(message.children[0].children[0].children[0].endsWith('line 12'))
  voiceDisplay = { multiline: true, maxLines: 3 }
  poll(); await settle()
  await drawing(undefined)
  assert.equal(drawnNodes.find(node => node.props.key === 'voice-multiline-message').props.height, 3)
  voiceDisplay = { multiline: false, maxLines: 3 }
  poll(); await settle()
  await drawing(undefined)
  assert.equal(drawnNodes.some(node => node.props.key === 'voice-multiline-message'), false)
  assert.equal(drawnNodes.some(node => node.props.key === 'voice-message-divider'), false)

})
