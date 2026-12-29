import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planUsageWait, windows } from '../plugin/lib/usage.js'

const NOW = Date.parse('2026-10-08T22:00:00Z')
const RETRY_WAIT_MS = 30 * 60000
const MAX_WAIT_HOURS = 6
const window = (kind, percentUsed, resetsAt) => ({ kind, percentUsed, resetsAt })

test('Codex reports window resets as Unix seconds', () => {
  assert.deepEqual(windows({ primary: { usedPercent: 100, resetsAt: NOW / 1000 } }),
    [window('primary', 100, new Date(NOW).toISOString())])
})
test('a usage limit waits to the reset plus two minutes', () => {
  const reset = new Date(NOW + 90 * 60_000).toISOString()
  const plan = planUsageWait({ rateLimits: [window('five_hour', 100, reset), window('seven_day', 40)], now: NOW })
  assert.equal(plan.action, 'wait')
  assert.equal(plan.ms, 92 * 60_000)
  assert.equal(plan.until, new Date(NOW + 92 * 60_000).toISOString())
  assert.match(plan.why, /five_hour/)
})
test('the latest reset among full windows wins', () => {
  const plan = planUsageWait({ rateLimits: [window('five_hour', 100, new Date(NOW + 60_000).toISOString()), window('seven_day', 100, new Date(NOW + 3 * 3600_000).toISOString())], now: NOW })
  assert.equal(plan.ms, 3 * 3600_000 + 2 * 60_000)
})
test('a reset beyond six hours stops the run', () => {
  const plan = planUsageWait({ rateLimits: [window('seven_day', 100, new Date(NOW + 30 * 3600_000).toISOString())], now: NOW })
  assert.equal(plan.action, 'stop')
  assert.match(plan.reason, /seven_day limit resets at .* beyond the 6-hour maximum wait/)
})
test('six hours counts from the first wait', () => {
  const waitingSince = new Date(NOW - 5 * 3600_000).toISOString()
  const plan = planUsageWait({ rateLimits: [window('five_hour', 100, new Date(NOW + 2 * 3600_000).toISOString())], now: NOW, waitingSince })
  assert.equal(plan.action, 'stop')
})
test('no reset time: try again in 30 minutes, until six hours have passed', () => {
  const plan = planUsageWait({ rateLimits: [], now: NOW })
  assert.deepEqual([plan.action, plan.ms], ['wait', RETRY_WAIT_MS])
  assert.match(plan.why, /no reset time/)
  assert.equal(planUsageWait({ rateLimits: [window('five_hour', 100)], now: NOW }).action, 'wait')
  const late = planUsageWait({ rateLimits: [], now: NOW, waitingSince: new Date(NOW - (MAX_WAIT_HOURS * 3600_000 - 60_000)).toISOString() })
  assert.equal(late.action, 'stop')
})
