#!/usr/bin/env node
import { setTimeout as sleep } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { drive, handover } from './lib/runner.js'
import { settings, resolveSettings } from './lib/settings.js'
import { storage } from './lib/storage.js'

const help = `node nightrunner.js start [name] [budget=200k] [sessions=25] [wait=on] [--background] -- "task"
  status [name|id]
  handover id
  stop [name|id]
  resume [name|id] [--background]
  configure user|project|id [budget=150k] [sessions=10] [wait=off]`

export function runner(cwd, report = console.log) {
  cwd = realpathSync.native(cwd)
  const store = storage(process.env.CODEX_HOME || join(homedir(), '.codex'), cwd)
  const { home, project } = store
  const user = join(home, 'nightrunner.json')
  const { read, write } = store
  const folder = join(home, 'nightrunner', createHash('sha256').update(cwd).digest('hex'))
  store.directory(folder, true)

  function file(id, suffix = '.json') {
    if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('Invalid run ID')
    return join(folder, id + suffix)
  }
  const active = run => ['ready', 'running', 'waiting', 'paused'].includes(run.state)
  function live(id) {
    const { pid } = read(file(id, '.lock'))
    if (!pid) return false
    try { process.kill(pid, 0); return true }
    catch (error) { return error.code !== 'ESRCH' }
  }

  function find(query, all = false) {
    const runs = readdirSync(folder).filter(f => /^[a-f0-9]{12}\.json$/.test(f))
      .map(f => {
        const run = read(join(folder, f))
        if (run.id !== f.slice(0, 12)) throw new Error('Run ID does not match filename')
        return run
      }).filter(r => all || active(r))
    const exact = runs.find(r => r.id === query)
    const matches = exact ? [exact] : runs.filter(r => !query || r.name === query || r.id.startsWith(query))
    if (!matches.length && (query || !all)) throw new Error('No matching run')
    if (matches.length > 1 && (!all || query)) throw new Error('Several runs match. Use an ID: ' + matches.map(r => r.id).join(', '))
    return matches
  }

  function show(run) {
    const state = run.state !== 'paused' && active(run) && !live(run.id) ? 'interrupted' : run.state
    const { budget, maxSessions, usageWait } = run.sources
    report([
      [run.id, run.name, state].filter(Boolean).join(' '),
      'session ' + run.session + '/' + run.maxSessions + ' (' + maxSessions + ')',
      'context ' + (run.tokens ?? '?') + '/' + run.budget + ' (' + budget + ')',
      'wait=' + (run.usageWait ? 'on' : 'off') + ' (' + usageWait + ')',
      run.threadId && 'thread ' + run.threadId, run.acceptedSession && 'turn accepted for session ' + run.acceptedSession,
      run.waitUntil && 'retry ' + run.waitUntil, run.warning, run.error, run.note
    ].filter(Boolean).join(' | '))
  }

  async function execute(id) {
    const lock = file(id, '.lock')
    // Publish a complete PID file exclusively, even on simultaneous resumes.
    if (existsSync(lock)) {
      if (live(id)) throw new Error('Run already live')
      rmSync(lock)
    }
    write(lock, { pid: process.pid }, true)
    const controller = new AbortController()
    const stop = () => controller.abort()
    const check = () => { if (existsSync(file(id, '.stop'))) stop() }
    const timer = setInterval(check, 500)
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
    try {
      const run = read(file(id))
      if (!active(run)) throw new Error('Run has ended')
      const save = () => {
        Object.assign(run, resolveSettings(read(file(id, '.settings')), run.project, run.user))
        write(file(id), run)
      }
      run.error = null
      run.state = 'running'
      save()
      process.send?.('started')
      process.disconnect?.()
      check()
      let last = ''
      try {
        await drive(run, () => {
          check()
          save()
          const key = run.state + run.session
          if (key !== last) show(run)
          last = key
        }, controller.signal, undefined, () => read(file(id, '.handover')).session === run.session)
      } catch (error) {
        if (controller.signal.aborted) run.state = existsSync(file(id, '.stop')) ? 'stopped' : 'paused'
        else {
          run.state = 'paused'
          run.error = error.message
          process.exitCode = 1
        }
      }
      write(file(id), run)
      show(run)
    } finally {
      clearInterval(timer)
      rmSync(lock, { force: true })
    }
  }

  async function delivery(id, next) {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const current = read(file(id))
      if (current.acceptedSession >= next || current.state !== 'running' || !live(id)) return show(current)
      await sleep(150)
    }
    report('Handover pending for ' + id + '. Check status before retrying.')
    show(read(file(id)))
  }

  return async function invoke(command, args, { task, note, background = true } = {}) {
    if (command === 'status') {
      const runs = find(args.join(' '), true)
      if (!runs.length) report('No runs in this folder.')
      return runs.forEach(show)
    }
    if (command === 'configure') {
      const target = args.shift()
      if (!target) throw new Error(help)
      const path = target === 'user' ? user : target === 'project' ? project : file(find(target)[0].id, '.settings')
      const config = read(path)
      if (args.length) {
        for (const [key, value] of Object.entries(settings(args, true))) {
          if (value === null) delete config[key]
          else config[key] = value
        }
        write(path, config)
      }
      return report(config)
    }
    let run
    if (command === 'handover' && !task) {
      if (!args[0]) throw new Error('Specify a run ID or a task and note')
      run = find(args[0])[0]
      if (run.state !== 'running' || !live(run.id)) throw new Error('Run is not running')
      if (run.session >= run.maxSessions) throw new Error('Session limit reached')
      write(file(run.id, '.handover'), { session: run.session })
      return delivery(run.id, run.session + 1)
    }
    if (command === 'start' || command === 'handover') {
      if (!task) throw new Error(help)
      const options = settings(args.filter(a => a.includes('=')))
      const id = randomUUID().replaceAll('-', '').slice(0, 12)
      run = { id, task, name: args.filter(a => !a.includes('=')).join(' '), session: 1, state: 'ready',
        project: read(project), user: read(user), startedAt: new Date().toISOString() }
      Object.assign(run, resolveSettings(options, run.project, run.user))
      if (command === 'handover') {
        if (run.maxSessions < 2) throw new Error('Handover needs at least two sessions')
        run.note = handover(JSON.stringify({ outcome: 'continue', note })).note
        run.session = 2
      }
      write(file(id, '.settings'), options)
      write(file(id), run)
    } else if (command === 'resume' || command === 'stop') {
      run = find(args.join(' '))[0]
      if (command === 'stop') {
        write(file(run.id, '.stop'), true)
        if (!live(run.id)) write(file(run.id), { ...run, state: 'stopped' })
        return report('Stop requested for ' + run.id)
      }
      if (live(run.id)) throw new Error('Run already live')
    } else throw new Error(help)
    if (!background) return execute(run.id)
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'resume', run.id], {
      cwd, windowsHide: true, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    })
    await new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', () => reject(new Error('Worker failed to start. Check status ' + run.id)))
      child.once('message', resolve)
    })
    child.unref()
    if (command === 'handover') return delivery(run.id, run.session)
    report('Started ' + run.id)
  }
}

async function main([command, ...args]) {
  if (!command || ['help', '--help', '-h'].includes(command)) return console.log(help)
  const split = args.indexOf('--')
  if (command !== 'start' && split !== -1) throw new Error(help)
  const task = split < 0 ? '' : args.splice(split).slice(1).join(' ').trim()
  const background = args.includes('--background')
  args = args.filter(a => a !== '--background')
  return runner(process.cwd())(command, args, { task, background })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
