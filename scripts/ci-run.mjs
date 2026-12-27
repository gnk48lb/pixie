// Runs a CI step. If it fails, the end of its output is repeated as an annotation, so the reason can be
// read from the check run itself without opening the log.
import { spawn } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'

const [title, ...command] = process.argv.slice(2)
const child = spawn(command.join(' '), { shell: true, stdio: ['inherit', 'pipe', 'pipe'] })
let tail = ''
for (const [from, to] of [
  [child.stdout, process.stdout],
  [child.stderr, process.stderr],
]) {
  from.on('data', (data) => {
    to.write(data)
    tail = (tail + data).slice(-6000)
  })
}
child.on('close', (code) => {
  if (code !== 0) {
    const text = stripVTControlCharacters(tail).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
    console.log(`::error title=${title}::${text}`)
  }
  process.exitCode = code ?? 1
})
