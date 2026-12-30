import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
const home = mkdtempSync(join(tmpdir(), 'night-probe-'))
const env = { ...process.env, CODEX_HOME: home }
// Discovery must work without a system Node executable.
for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') env[key] = home
const exe = process.argv[2]

try {
  let discovered = false
  for (const args of [['marketplace','add',resolve(process.argv[3])],['add','nightrunner@nightrunner']]) {
    console.log(execFileSync(exe,['plugin',...args], {env,encoding:'utf8'}).slice(0,400))
  }
  const child = spawn(exe,['app-server'], {env,cwd:home,stdio:['pipe','pipe','inherit']})
  const send = (id,method,params) => child.stdin.write(JSON.stringify({id,method,params})+'\n')
  send(1,'initialize',{clientInfo:{name:'probe',version:'1'}})
  setTimeout(()=>child.kill(),15000).unref()
  for await (const line of createInterface({ input:child.stdout })) {
    const m=JSON.parse(line)
    if (m.id===1) send(2,'mcpServerStatus/list',{})
    else if(m.id===2) {
      const server = m.result?.data.find(x => x.name === 'nightrunner')
      discovered = !!server && Object.keys(server.tools).length === 6 && !!server.tools.handover
      child.stdin.end()
    } else if(line.includes('nightrunner')) console.log(line.slice(0,500))
  }
  assert.ok(discovered, 'Codex did not discover Nightrunner tools')
} finally {
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 })
}
