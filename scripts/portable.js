import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = 'dist/nightrunner-' + process.platform + '-' + process.arch
const bin = dirname(process.execPath)
const license = [join(bin, 'LICENSE'), join(bin, '../LICENSE')].find(p => existsSync(p) && readFileSync(p, 'utf8').includes('Node.js'))
if (!license) throw new Error('Build using an official Node distribution including LICENSE')
mkdirSync(root, { recursive: true })
for (const file of ['plugin', '.agents/plugins/marketplace.json', 'LICENSE', 'README.md']) {
  cpSync(file, join(root, file), { recursive: true })
}
const exe = process.platform === 'win32' ? 'node.exe' : 'node'
cpSync(process.execPath, join(root, 'plugin', exe))
cpSync(license, join(root, 'plugin/NODE-LICENSE'))
const config = join(root, 'plugin/.mcp.json')
const manifest = JSON.parse(readFileSync(config))
manifest.mcpServers.nightrunner.command = './' + exe
writeFileSync(config, JSON.stringify(manifest, null, 2) + '\n')
console.log(root)
