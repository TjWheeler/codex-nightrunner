import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drive, handover } from '../plugin/lib/runner.js'
import { resolveSettings, settings } from '../plugin/lib/settings.js'

const initial = () => ({ session: 1, ...resolveSettings({}, {}, {}) })
const result = (outcome, note, rateLimits = []) => ({
  turn: { status: 'completed' }, answer: JSON.stringify({ outcome, note }), rateLimits
})
const runWith = (run, attempt) => drive(run, () => {}, new AbortController().signal, attempt)

test('settings honor run, project and user precedence, including false', () => {
  const config = resolveSettings(settings(['budget=1.5k']), { usageWait: false }, { maxSessions: 8, usageWait: true })
  assert.deepEqual(config, { budget: 1500, usageWait: false, maxSessions: 8,
    sources: { budget: 'run', usageWait: 'project', maxSessions: 'user' } })
  for (const bad of ['budget=999', 'sessions=-1', 'sessions=1.2', 'wait=maybe', 'notify=on']) {
    assert.throws(() => settings([bad]))
  }
})

test('invalid results cannot trigger more work', () => {
  for (const value of [undefined, 'bad', '{}', '{"outcome":"continue","note":" "}',
    JSON.stringify({ outcome: 'continue', note: 'a'.repeat(8001) })]) {
    assert.throws(() => handover(value))
  }
})

test('continue resets thread and context, blocked retains the question', async () => {
  const run = { ...initial(), threadId: 'first', tokens: 300000, nudged: true }
  await runWith(run, async r => {
    if (r.session === 1) return result('continue', 'next phase')
    assert.equal(r.threadId, null)
    assert.equal(r.nudged, false)
    assert.equal(r.tokens, 0)
    assert.equal(r.note, 'next phase')
    return result('blocked', 'Which database?')
  })
  assert.equal(run.state, 'blocked')
  assert.equal(run.note, 'Which database?')
})

test('session cap stops at 25 with the last handover intact', async () => {
  const run = initial()
  await runWith(run, async () => result('continue', 'remaining work'))
  assert.equal(run.session, 25)
  assert.equal(run.state, 'session limit')
  assert.equal(run.note, 'remaining work')
})

test('completed turn at 100% stops before another handover', async () => {
  const run = initial()
  await runWith(run, async () => result('continue', 'next', [{ percentUsed: 100 }]))
  assert.equal(run.state, 'usage window exhausted')
  assert.equal(run.session, 1)
})

test('usage waits are cancellable, and disabled waits pause immediately', async () => {
  const run = initial()
  const attempt = async () => ({ turn: { status: 'failed', error: { codexErrorInfo: 'usageLimitExceeded' } }, rateLimits: [] })
  const controller = new AbortController()
  await assert.rejects(drive(run, () => {
    if (run.state === 'waiting') controller.abort()
  }, controller.signal, attempt), { name: 'AbortError' })
  assert.ok(run.waitUntil)
  run.usageWait = false
  await assert.rejects(runWith(run, attempt), /wait=off/)
  assert.equal(run.session, 1)
})
