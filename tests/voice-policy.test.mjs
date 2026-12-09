import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { codingResultText, stoppedCodingResult, codingAcknowledgement, liveInstructions, gptLiveInstructions, conversationRecall, noHandoffTalk, spokenTechnicalText } from '../host/voice-policy.js'

test('questions about images or the screen go to the coding session, stated early', () => {
  const text = liveInstructions()
  const rule = text.indexOf('whether you can see something')
  assert.ok(rule > 0, 'the rule covers "can you see" questions')
  assert.ok(rule < text.indexOf('Speak naturally'), 'the rule comes right after the opening line, before the speaking style')
  assert.match(text, /delegate that exact question to the coding session/)
  assert.match(text, /never say that you cannot see it, cannot see images, or that the user should describe it/)
  assert.equal(text.match(/cannot see/g).length, 3, 'stated once, not duplicated')
})

test('every provider gets contextual acknowledgements and no routing talk', async () => {
  assert.match(codingAcknowledgement, /latest message, the surrounding conversation, and what you are actually about to do/)
  assert.match(codingAcknowledgement, /Avoid habitual filler and canned phrase rotation/)
  assert.ok(liveInstructions().includes(codingAcknowledgement), 'realtime providers and GPT Live')
  const pipeline = await readFile(new URL('../media/pipeline.js', import.meta.url), 'utf8')
  assert.match(pipeline, /spoken replies\. \$\{codingAcknowledgement\}/, 'pipeline providers')
})

test('no reply, result, or acknowledgement mentions a handoff or reads technical text aloud', async () => {
  assert.match(noHandoffTalk, /Never say that you passed, handed, sent, forwarded, delegated, or dispatched anything/)
  assert.match(noHandoffTalk, /never mention a coding agent, coding session, another assistant, a tool, or a handoff/)
  assert.match(spokenTechnicalText, /Never read file paths, shell commands, URLs, code, or long identifiers aloud/)
  for (const rule of [noHandoffTalk, spokenTechnicalText]) {
    assert.ok(liveInstructions().includes(rule), 'realtime providers and GPT Live')
    for (const file of ['../media/pipeline.js', '../host/realtime-voice.js']) {
      const source = await readFile(new URL(file, import.meta.url), 'utf8')
      const name = rule === noHandoffTalk ? 'noHandoffTalk' : 'spokenTechnicalText'
      assert.ok(source.includes(`\${${name}}`), `${file} speaks with ${name}`)
    }
  }
})


test('stopped work is acknowledged in the user language without treating it as a failure', () => {
  for (const status of ['aborted', 'stopped']) {
    assert.equal(codingResultText({ status, text: '' }), 'The user stopped the coding work.')
    assert.equal(codingResultText({ status, text: 'An unfinished answer' }), 'The user stopped the coding work.')
  }
  assert.equal(codingResultText({ status: 'failed', text: '' }), 'Claude could not complete that request.')
  assert.equal(codingResultText({ status: 'complete', text: 'Fixed.' }), 'Fixed.')
  assert.ok(liveInstructions().includes(stoppedCodingResult))
  assert.match(stoppedCodingResult, /user’s language/)
  assert.match(stoppedCodingResult, /Do not apologize, ask them to retry/)
})


test('GPT Live disables listening sounds by default and allows them only during active speech when enabled', () => {
  const policy = options => gptLiveInstructions(options).split('\n').find(line => line.startsWith('Backchannel policy:'))
  assert.equal(policy(), policy({ backchannelEnabled: false }))
  assert.match(policy(), /Backchanneling is entirely disallowed.*pauses, silence.*Follow the coding progress policy/)
  assert.match(policy({ backchannelEnabled: true }), /only while the user is actively speaking.*Do not make listening sounds during pauses, silence/)
})

test('GPT Live uses its documented native delegation trigger before promising workspace work', async () => {
  const text = gptLiveInstructions()
  for (const heading of ['Backchannel policy:', 'Interruption policy:', 'Delegation policy:', 'Backend tools:',
    'Generate <|SpawnThinking|> when:', 'Do not generate <|SpawnThinking|> when:']) assert.ok(text.includes(heading))
  assert.match(text, /how much is done, what changed/)
  assert.match(text, /accepts a clear actionable proposal/)
  assert.match(text, /Wait for the client admission notice before acknowledging that work is underway/)
  assert.equal(liveInstructions().includes('<|SpawnThinking|>'), false, 'other providers retain their own tool protocol')
  const source = await readFile(new URL('../host/voice-server.js', import.meta.url), 'utf8')
  assert.ok(source.includes('${gptLiveInstructions('), 'the actual GPT-Live session must use this prompt')
})


test('follow-up recall uses conversation context before requesting fresh workspace work', async () => {
  for (const prompt of [liveInstructions(), gptLiveInstructions()]) {
    assert.ok(prompt.includes(conversationRecall))
    assert.match(prompt, /A few intervening turns do not make an earlier answer stale/)
    assert.match(prompt, /Do not recheck a result merely because the user asks about it again/)
    assert.match(prompt, /explicitly asks for fresh verification/)
  }
  const pipeline = await readFile(new URL('../media/pipeline.js', import.meta.url), 'utf8')
  assert.ok(pipeline.includes('${conversationRecall}'))
  assert.match(gptLiveInstructions(), /Answer from that context without another backend request/)
})


test('coding admission is factual context and does not order an acknowledgement to stop', async () => {
  const source = await readFile(new URL('../host/voice-server.js', import.meta.url), 'utf8')
  assert.match(source, /accepted: `The coding request was admitted\. \$\{codingProgressInstruction\(providerSettings\.progressMode\)\}/)
  for (const text of [liveInstructions(), gptLiveInstructions()]) {
    assert.match(text, /finish that same brief sentence naturally/)
    assert.match(text, /Do not repeat an acknowledgement already completed/)
    assert.match(text, /after one brief acknowledgement, end your spoken reply and wait silently/)
  }
})

test('Outcome only forbids interim remarks independently of backchanneling', () => {
  for (const instructions of [liveInstructions, gptLiveInstructions]) {
    for (const backchannelEnabled of [false, true]) {
      const outcome = instructions({ progressMode: 'outcome', backchannelEnabled })
      assert.match(outcome, /Do not narrate pending work, reassure the user that you are still working, or promise to report back/)
      assert.match(outcome, /Fresh user questions and corrections still get a response/)
      assert.doesNotMatch(outcome, /report a new result or progress update/)
      const milestones = instructions({ progressMode: 'milestones', backchannelEnabled })
      assert.match(milestones, /report a milestone only when the host supplies one explicitly/)
      assert.doesNotMatch(milestones, /Outcome only:/)
    }
  }
})
