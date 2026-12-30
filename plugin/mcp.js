import { createInterface } from 'node:readline'
import { isAbsolute } from 'node:path'
import { runner } from './nightrunner.js'

const string = description => ({ type: 'string', minLength: 1, description })
const cwd = string('Absolute path of the current project directory.')
const run = string('Run ID or unambiguous name.')
const settings = {
  budget: string('Context budget, e.g. 150k.'),
  sessions: string('Maximum session count, e.g. 5.'),
  wait: string('on or off.')
}
const start = {
  name: string('Optional run name without equals signs.'),
  task: string('The user-authorized task and its constraints.'),
  ...settings
}
function tool(name, description, properties, required = []) {
  return { name, description, inputSchema: {
    type: 'object', properties: { cwd, ...properties }, required: ['cwd', ...required], additionalProperties: false
  } }
}
const tools = [
  tool('start', 'Start one background run only on explicit request. For a handover use handover directly.', start, ['task']),
  tool('handover', 'Transfer this chat to a fresh Codex worker with task and note, OR request the running worker to hand over with run alone. Never start a preliminary run.', {
    run, ...start, note: { ...string('Progress, decisions, pending questions, files and next steps.'), maxLength: 8000 }
  }),
  tool('status', 'Inspect runs, thread IDs, accepted turns and latest notes.', { run }),
  tool('stop', 'Stop a run.', { run }, ['run']),
  tool('resume', 'Resume an interrupted or paused run.', { run }, ['run']),
  tool('configure', 'Read or update settings. Use default to remove a setting.', {
    target: string('project, user or run ID'), ...settings
  }, ['target'])
]

async function call({ name, arguments: args }) {
  const schema = tools.find(t => t.name === name)?.inputSchema
  if (!schema || !args || schema.required.some(k => !Object.hasOwn(args, k))) throw new Error('Unknown tool or missing argument')
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, key) || typeof value !== 'string' || !value.trim()) throw new Error('Invalid argument: ' + key)
  }
  if (!isAbsolute(args.cwd)) throw new Error('Expected an absolute project path')
  if (process.env.NIGHTRUNNER_WORKER && name !== 'status') throw new Error('Workers must return their structured outcome directly')
  if (name === 'handover' && (args.run ? Object.keys(args).length !== 2 : !args.task || !args.note)) {
    throw new Error('Supply run alone or task and note with optional run settings')
  }
  if (args.name?.includes('=')) throw new Error('Invalid name')
  const words = [args.run || args.name || args.target].filter(Boolean)
  for (const key of Object.keys(settings)) if (args[key]) words.push(key + '=' + args[key])
  const output = []
  const invoke = runner(args.cwd, value => output.push(typeof value === 'string' ? value : JSON.stringify(value)))
  await invoke(name, words, args)
  return output.join('\n')
}

const content = text => [{ type: 'text', text }]
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  let message
  try { message = JSON.parse(line) }
  catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); continue }
  const { id, method, params } = message ?? {}
  if (id == null) continue
  let result
  if (method === 'initialize') {
    const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
    result = {
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'nightrunner', version: '0.2.0' }
    }
  } else if (method === 'ping') result = {}
  else if (method === 'tools/list') result = { tools }
  else if (method === 'tools/call') {
    try { result = { content: content(await call(params)) } }
    catch (error) { result = { isError: true, content: content(error.message) } }
  } else {
    send({ id, error: { code: -32601, message: 'Method not found' } })
    continue
  }
  send({ id, result })
}
