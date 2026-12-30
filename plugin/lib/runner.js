import { setTimeout as sleep } from 'node:timers/promises'
import { runTurn } from './codex.js'
import { planUsageWait } from './usage.js'

export function handover(answer) {
  const { outcome, note } = JSON.parse(answer || '{}')
  if (!['continue', 'complete', 'blocked'].includes(outcome) ||
      typeof note !== 'string' || note.length > 8000 || (outcome !== 'complete' && !note.trim())) {
    throw new Error('Invalid handover: expected an outcome and a note up to 8000 characters')
  }
  return { outcome, note: note.trim() }
}

export async function drive(run, save, signal, attempt = runTurn, requested) {
  while (true) {
    signal.throwIfAborted()
    if (run.waitUntil && run.usageWait && Date.parse(run.waitUntil) > Date.now()) {
      run.state = 'waiting'
      save()
      await sleep(Date.parse(run.waitUntil) - Date.now(), undefined, { signal })
    }
    run.waitUntil = null
    run.state = 'running'
    save()
    const { turn, answer, rateLimits } = await attempt(run, signal, save, undefined, requested)
    signal.throwIfAborted()
    save()
    if (rateLimits.some(w => w.percentUsed > 100 || (turn.status === 'completed' && w.percentUsed >= 100))) {
      run.state = 'usage window exhausted'
      if (answer) run.note = handover(answer).note
      return
    }
    if (turn.status !== 'completed') {
      const error = turn.error
      if (!['usageLimitExceeded', 'rateLimitExceeded'].includes(error?.codexErrorInfo)) {
        throw new Error(error?.message || 'Turn ' + turn.status)
      }
      if (!run.usageWait) throw new Error('Usage limit reached with wait=off')
      const now = Date.now()
      run.waitingSince ??= new Date(now).toISOString()
      const plan = planUsageWait({ rateLimits, now, waitingSince: run.waitingSince })
      if (plan.action === 'stop') {
        run.state = plan.reason
        return
      }
      run.waitUntil = plan.until
      continue
    }
    const { outcome, note } = handover(answer)
    run.waitingSince = null
    run.note = note
    if (outcome !== 'continue' || run.session >= run.maxSessions) {
      run.state = outcome === 'continue' ? 'session limit' : outcome
      return
    }
    Object.assign(run, { session: run.session + 1, threadId: null, tokens: 0, nudged: false, warning: null })
    save()
  }
}
