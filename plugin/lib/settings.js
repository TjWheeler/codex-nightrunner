export function parseTokens(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 1000 ? value : null
  const m = /^\s*(\d+(?:\.\d+)?)\s*(k)?\s*$/i.exec(String(value ?? ''))
  if (!m) return null
  const n = Math.round(Number(m[1]) * (m[2] ? 1000 : 1))
  return Number.isSafeInteger(n) && n >= 1000 ? n : null
}
export function parseSessions(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 1 ? value : null
  const m = /^\s*(\d+)\s*$/.exec(String(value ?? ''))
  if (!m) return null
  const n = Number(m[1])
  return Number.isSafeInteger(n) && n >= 1 ? n : null
}
export function parseOnOff(value) {
  if (typeof value === 'boolean') return value
  const v = String(value ?? '').trim().toLowerCase()
  if (['on', 'true', 'yes'].includes(v)) return true
  if (['off', 'false', 'no'].includes(v)) return false
  return null
}

const fields = {
  budget: ['budget', parseTokens, 200000],
  sessions: ['maxSessions', parseSessions, 25],
  wait: ['usageWait', parseOnOff, true]
}

export function settings(words, allowDefault = false) {
  const patch = {}
  for (const word of words) {
    const [key, value] = word.split(/=(.*)/s)
    if (!Object.hasOwn(fields, key)) throw new Error('Unknown setting: ' + key)
    const [field, parse] = fields[key]
    if (allowDefault && value === 'default') patch[field] = null
    else {
      patch[field] = parse(value)
      if (patch[field] === null) throw new Error('Invalid setting: ' + word)
    }
  }
  return patch
}

export function resolveSettings(run, project, user) {
  const result = { sources: {} }
  for (const [key, parse, fallback] of Object.values(fields)) {
    for (const [source, config] of Object.entries({ run, project, user, default: { [key]: fallback } })) {
      if (config[key] == null) continue
      result[key] = parse(config[key])
      if (result[key] === null) throw new Error('Invalid ' + key + ' in ' + source + ' settings')
      result.sources[key] = source
      break
    }
  }
  return result
}
