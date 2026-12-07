/** GPT Live output can continue without another host request. Bound repetition independently of it. */
const wordsOf = text => text.normalize('NFKC').toLocaleLowerCase('und').match(/[\p{L}\p{N}]+/gu) ?? []

export function createLiveLoopGuard() {
  let words = [], partialWord = '', partialSentence = ''
  const sentences = new Map()
  return {
    /** Only fresh user speech resets the detector; playback pauses and host updates do not. */
    observe(role, delta) {
      if (typeof delta !== 'string' || !delta) return false
      if (role === 'user') {
        if (!delta.trim()) return false
        words = []; partialWord = ''; partialSentence = ''; sentences.clear()
        return false
      }
      if (role !== 'assistant') return false
      // Count complete sentences too, so a long multi-sentence result cannot evade
      // the bounded consecutive-phrase window by repeating the entire result.
      const complete = (partialSentence + delta).split(/[.!?。！？]+/u)
      partialSentence = complete.pop().slice(-16000)
      for (const sentence of complete) {
        const tokens = wordsOf(sentence)
        if (tokens.length < 8 || tokens.length > 256) continue
        const key = tokens.join(' ')
        const count = (sentences.get(key) ?? 0) + 1
        if (count >= 3) return true
        sentences.delete(key)
        sentences.set(key, count)
        if (sentences.size > 128) sentences.delete(sentences.keys().next().value)
      }
      // Provider fragments may split words or omit punctuation. Match three adjacent
      // copies of an 8–128 word phrase, without depending on fragment boundaries.
      const tokens = (partialWord + delta).normalize('NFKC').toLocaleLowerCase('und').split(/[^\p{L}\p{N}]+/u)
      partialWord = tokens.pop().slice(-512)
      for (const word of tokens) {
        if (!word) continue
        words.push(word)
        if (words.length > 384) words.shift()
        for (let size = 8; size <= Math.min(128, Math.floor(words.length / 3)); size++) {
          const end = words.length
          let same = true
          for (let i = 0; i < size; i++) {
            if (words[end - 1 - i] !== words[end - 1 - i - size]
              || words[end - 1 - i] !== words[end - 1 - i - size * 2]) { same = false; break }
          }
          if (same) return true
        }
      }
      return false
    },
  }
}

/** Isolate short listening loops from the guard that handles repeated full replies. */
export function createLiveBackchannelGuard() {
  let count = 0, partial = ''
  const cue = /^(?:m{2,}|hm{2,})$/u
  const reset = () => { count = 0; partial = '' }
  return {
    reset,
    observe(role, delta, allowed) {
      if (typeof delta !== 'string' || !delta) return count >= 5
      if (allowed || (role === 'user' && delta.trim())) { reset(); return false }
      if (role !== 'assistant') return count >= 5
      const words = (partial + delta).normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u)
      partial = words.pop().slice(-512)
      for (const word of words) {
        if (word) count = cue.test(word) ? Math.min(5, count + 1) : 0
      }
      // Let fresh substantive text through even if its first word is still arriving.
      if (partial && !/^(?:m+|hm*|h)$/u.test(partial)) count = 0
      return count >= 5
    },
  }
}

/** No transcript is evidence to wait, not evidence that the user asked a question. */
export function silenceMissingTranscript(send, missingTranscript) {
  return (message, eligible) => send(message.type === 'session.commentary.append' && message.content === missingTranscript
    ? { ...message, type: 'session.thinking.append',
      content: 'No fresh user transcript is available for this handoff. Do not speak, ask the user to repeat, or delegate again. Wait silently for fresh user speech.' }
    : message, eligible)
}
