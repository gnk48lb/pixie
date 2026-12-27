// Puts the Node that will run pi inside the installer: the one running this script, with its license.
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const major = Number(process.versions.node.split('.')[0])
if (major !== 24) throw new Error(`The installer ships Node 24; this is ${process.version}.`)

// The license sits next to node.exe on Windows and one level up elsewhere.
const license = [dirname(process.execPath), dirname(dirname(process.execPath))]
  .map((dir) => join(dir, 'LICENSE'))
  .find(existsSync)
if (!license) throw new Error('Node’s LICENSE file was not found next to the executable.')

const target = fileURLToPath(new URL('../build/node', import.meta.url))
rmSync(target, { recursive: true, force: true })
mkdirSync(target, { recursive: true })
copyFileSync(process.execPath, join(target, basename(process.execPath)))
copyFileSync(license, join(target, 'LICENSE'))
console.log(`Staged ${process.version} from ${process.execPath}`)
