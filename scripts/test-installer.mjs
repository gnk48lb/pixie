// Installs the built installer into a folder with spaces and Chinese characters, then runs the
// end-to-end tests against the installed app: what a user does, without the clicks.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.platform !== 'win32') throw new Error('The installer only runs on Windows.')
const installer = readdirSync('dist').find((name) => /^pincers-setup-.*\.exe$/.test(name))
if (!installer) throw new Error('No installer in dist.')

const target = join(mkdtempSync(join(tmpdir(), 'pincers-install-')), '安装 测试 pincers')
// NSIS takes everything after /D= as the folder, so it goes last and unquoted.
const install = spawnSync(join('dist', installer), ['/S', `/D=${target}`], {
  stdio: 'inherit',
  windowsVerbatimArguments: true,
  timeout: 600_000,
})
if (install.status !== 0) throw new Error(`The installer exited with ${install.status ?? install.signal}.`)

const exe = join(target, 'Pincers.exe')
for (const file of [
  'Pincers.exe',
  'resources/node/node.exe',
  'resources/node/LICENSE',
  'resources/list-sessions.mjs',
  'resources/bin/pi.cmd',
  'resources/app.asar.unpacked/node_modules/node-pty/prebuilds/win32-x64/conpty.node',
  'resources/app.asar.unpacked/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js',
]) {
  if (!existsSync(join(target, file))) throw new Error(`Missing after install: ${file}`)
}
console.log(`Installed ${installer} to ${target}`)

const tests = spawnSync('npx', ['playwright', 'test'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, PINCERS_E2E_APP: exe },
})
process.exitCode = tests.status ?? 1
