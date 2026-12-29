import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'nightrunner-'))
  // Windows can briefly retain handles to Codex's SQLite files after shutdown.
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 }))
  const cwd = join(root, 'project')
  const home = join(root, 'home')
  mkdirSync(cwd)
  mkdirSync(home)
  const env = { ...process.env, CODEX_HOME: home }
  return { cwd, home, env, async cli(...args) {
    const { stdout } = await promisify(execFile)(process.execPath, [resolve('plugin/nightrunner.js'), ...args],
      { cwd, env, timeout: 30000 })
    return stdout
  } }
}

test('settings, validation and missing executable recovery', async t => {
  const { env, cli } = fixture(t)
  env.NIGHTRUNNER_CODEX = 'nonexistent-test-codex'
  await cli('configure', 'user', 'sessions=3')
  await cli('configure', 'project', 'budget=50k')
  await assert.rejects(cli('start', 'sessions=0', '--', 'task'), /Invalid setting/)
  await assert.rejects(cli('start', 'docs', 'wait=off', '--', 'task'))
  assert.match(await cli('status'), /docs paused.*1\/3 \(user\).*50000 \(project\).*off \(run\).*ENOENT/)
  await cli('configure', 'docs', 'sessions=5')
  await assert.rejects(cli('resume', 'docs'))
  assert.match(await cli('status'), /1\/5/)
  await cli('stop')
  assert.match(await cli('status'), /stopped/)
  await assert.rejects(cli('resume'), /No matching run/)
})

test('installed Codex hands off to a fresh thread via local Responses fixture', {
  skip: !process.env.TEST_CODEX
}, async t => {
  const { home, cli } = fixture(t)
  const requests = []
  const server = createServer(async (req, res) => {
    if (!req.url.includes('responses')) return res.writeHead(404).end()
    const parts = []
    for await (const chunk of req) parts.push(chunk)
    requests.push({ headers: req.headers, body: Buffer.concat(parts).toString() })
    const text = requests.length === 1 ? '{"outcome":"continue","note":"check the index"}' : '{"outcome":"complete","note":"verified"}'
    const item = { type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text }] }
    const usage = { input_tokens: 100, output_tokens: 20, total_tokens: 120 }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const event of [
      { type: 'response.created', response: { id: 'resp_1' } },
      { type: 'response.output_item.done', item },
      { type: 'response.completed', response: { id: 'resp_1', status: 'completed', output: [item], usage } }
    ]) res.write('data: ' + JSON.stringify(event) + '\n\n')
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  server.unref()
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  writeFileSync(join(home, 'config.toml'), `model="gpt-5.4"
model_provider="mock"
[model_providers.mock]
name="Mock"
base_url="http://127.0.0.1:${server.address().port}/v1"
wire_api="responses"
`)
  const result = await cli('start', 'docs', 'sessions=2', '--', 'Build documentation')
  assert.match(result, /complete.*2\/2.*120\/200000.*verified/)
  assert.equal(requests.length, 2)
  assert.ok(requests[1].body.includes('check the index'))
  assert.ok(requests[1].body.includes('Build documentation'))
  assert.ok(requests[0].headers['thread-id'])
  assert.notEqual(requests[0].headers['thread-id'], requests[1].headers['thread-id'])
})

test('project directory links cannot redirect settings or start a run', async t => {
  const { cwd, home, cli } = fixture(t)
  const outside = join(home, 'nightrunner.json')
  writeFileSync(outside, '{"budget":12345}')
  symlinkSync(home, join(cwd, '.codex'), 'junction')
  await assert.rejects(cli('configure', 'project', 'budget=25k'), /unlinked directory/)
  await assert.rejects(cli('start', '--', 'test'), /unlinked directory/)
  assert.equal(readFileSync(outside, 'utf8'), '{"budget":12345}')
  assert.match(await cli('status'), /No runs/)
})

test('project file symlinks, including dangling ones, are rejected', async t => {
  const { cwd, home, cli } = fixture(t)
  mkdirSync(join(cwd, '.codex'))
  const target = join(home, 'outside.json')
  try { symlinkSync(target, join(cwd, '.codex/nightrunner.json'), 'file') }
  catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM') return t.skip('File symlinks unavailable')
    throw error
  }
  await assert.rejects(cli('configure', 'project', 'sessions=2'), /unlinked regular file/)
  assert.ok(!readdirSync(home).includes('outside.json'))
  writeFileSync(target, '{"secret":"private"}')
  await assert.rejects(cli('configure', 'project'), /unlinked regular file/)
  await assert.rejects(cli('configure', 'project', 'sessions=2'), /unlinked regular file/)
  await assert.rejects(cli('start', '--', 'test'), /unlinked regular file/)
  assert.equal(readFileSync(target, 'utf8'), '{"secret":"private"}')
})

test('legacy project state is ignored and remains untouched', async t => {
  const { cwd, home, cli } = fixture(t)
  const old = join(cwd, '.nightrunner')
  mkdirSync(old)
  writeFileSync(join(old, 'run.json'), '{"active":true}')
  symlinkSync(home, join(old, 'runs'), 'junction')
  assert.match(await cli('status'), /No runs/)
  assert.deepEqual(readdirSync(home), ['nightrunner'])
  assert.equal(readFileSync(join(old, 'run.json'), 'utf8'), '{"active":true}')
})

test('refuses a redirected state directory and an in-project Codex home', async t => {
  const { cwd, home, cli, env } = fixture(t)
  symlinkSync(cwd, join(home, 'nightrunner'), 'junction')
  await assert.rejects(cli('status'), /unlinked directory/)
  env.CODEX_HOME = join(cwd, '.codex')
  await assert.rejects(cli('status'), /outside the project/)
  assert.deepEqual(readdirSync(cwd), [])
})

test('a stored ID must match its run filename before any updates', async t => {
  const { home, cli } = fixture(t)
  await cli('status')
  const base = join(home, 'nightrunner')
  const dir = join(base, readdirSync(base)[0])
  writeFileSync(join(dir, 'aaaaaaaaaaaa.json'), '{"id":"../wrong","state":"paused"}')
  await assert.rejects(cli('stop'), /Run ID does not match filename/)
  assert.equal(readdirSync(base).length, 1)
})

test('a multiply linked project file cannot be read or rewritten', async t => {
  const { cwd, home, cli } = fixture(t)
  mkdirSync(join(cwd, '.codex'))
  const target = join(home, 'outside.json')
  writeFileSync(target, '{"budget":12345}')
  linkSync(target, join(cwd, '.codex/nightrunner.json'))
  await assert.rejects(cli('configure', 'project', 'budget=30k'), /unlinked regular file/)
  assert.equal(readFileSync(target, 'utf8'), '{"budget":12345}')
})
