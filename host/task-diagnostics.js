/** Trace actual host transitions without recording speech, answers, or credentials. */
export function traceTaskPersistence(save, current, log = console.info, now = Date.now) {
  return async task => {
    const previous = current(task.sessionId)
    const saved = await save(task)
    if (previous?.id !== task.id || previous.status !== task.status
      || previous.turnId !== task.turnId || previous.submissionState !== task.submissionState) {
      log('Claude voice task transition', JSON.stringify({
        at: now(), sessionId: task.sessionId, requestId: task.id,
        previousStatus: previous?.id === task.id ? previous.status : null,
        status: task.status, turnId: task.turnId ?? null,
        submissionState: task.submissionState ?? null,
        sinceClaimMs: Number.isSafeInteger(task.claimedAt) ? now() - task.claimedAt : null,
        resultCharacters: typeof task.result === 'string' ? task.result.length : 0,
        recoveryEvidence: task.recoveryEvidence ?? null,
      }))
    }
    return saved
  }
}
