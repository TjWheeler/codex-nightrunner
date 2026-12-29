const MAX_WAIT_HOURS = 6
const RETRY_WAIT_MS = 30 * 60 * 1000
const RESUME_MARGIN_MS = 2 * 60 * 1000
const exhaustedWindows = windows => windows.filter(w => w.percentUsed >= 100)

export function windows(snapshot) {
  return ['primary', 'secondary'].flatMap(kind => {
    const w = snapshot?.[kind]
    return w ? [{ kind, percentUsed: w.usedPercent, resetsAt: w.resetsAt == null ? null : new Date(w.resetsAt * 1000).toISOString() }] : []
  })
}
export function planUsageWait({ rateLimits = [], now, waitingSince = null }) {
  const since = waitingSince ? Date.parse(waitingSince) : now
  const leftMs = since + MAX_WAIT_HOURS * 3600 * 1000 - now
  const full = exhaustedWindows(rateLimits).map(w => ({ kind: w.kind, t: Date.parse(w.resetsAt ?? '') }))
  if (full.length && full.every(w => Number.isFinite(w.t))) {
    const last = full.reduce((a, w) => (w.t > a.t ? w : a))
    const until = Math.max(last.t, now) + RESUME_MARGIN_MS
    if (until - now > leftMs) {
      return { action: 'stop', reason: `usage limit: the ${last.kind} limit resets at ${new Date(last.t).toISOString()}, beyond the ${MAX_WAIT_HOURS}-hour maximum wait` }
    }
    return { action: 'wait', until: new Date(until).toISOString(), ms: until - now, why: `the ${last.kind} usage limit resets` }
  }
  if (leftMs < RETRY_WAIT_MS) return { action: 'stop', reason: `usage limit: no reset time was reported, and the run has waited ${MAX_WAIT_HOURS} hours` }
  return { action: 'wait', until: new Date(now + RETRY_WAIT_MS).toISOString(), ms: RETRY_WAIT_MS, why: 'no reset time was reported, so nightrunner tries again' }
}
