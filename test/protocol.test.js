import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runTurn } from '../plugin/lib/codex.js'

// Exercise the stdio boundary without a model or a Codex installation.
const server = `
  const send = value => console.log(JSON.stringify(value))
  const event = (method, params) => send({ method, params: { threadId: 'main', turnId: 't', ...params } })
  let reminders = 0
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { method, id, params } = JSON.parse(line)
    if (method === 'initialize') send({ id, result: {} })
    if (method === 'thread/resume') send({ id, result: { thread: { id: params.threadId } } })
    if (method === 'turn/start') {
      send({ id, result: { turn: { id: 't' } } })
      event('turn/completed', { threadId: 'child', turn: { status: 'failed' } })
      for (const totalTokens of [900, 1000, 1100]) {
        event('thread/tokenUsage/updated', { tokenUsage: { last: { totalTokens } } })
      }
      setTimeout(() => {
        event('item/completed', { item: { type: 'agentMessage', text: String(reminders) } })
        event('item/completed', { threadId: 'child', item: { type: 'agentMessage', text: 'wrong' } })
        event('turn/completed', { turn: { status: 'completed' } })
      }, 200)
    }
    if (method === 'turn/steer' && params.expectedTurnId === 't' && params.threadId === 'main') {
      reminders++
      send({ id, result: {} })
    }
  })
`

test('resume steers the main turn once at budget and ignores child results', async () => {
  const run = { threadId: 'main', budget: 1000, session: 2, maxSessions: 3, task: 'test' }
  const updates = []
  const result = await runTurn(run, AbortSignal.timeout(5000),
    () => updates.push([run.tokens, run.nudged]), [process.execPath, '-e', server])
  assert.equal(result.turn.status, 'completed')
  assert.equal(result.answer, '1')
  assert.deepEqual(updates.slice(1), [[900, undefined], [1000, true], [1100, true]])
})
