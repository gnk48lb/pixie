// Prints the sessions pi has saved, as JSON. Node runs this in a process of its own (see
// ../main/sessions.ts), so Pincers lists sessions with pi's own code without loading pi into the app.
// What was read is kept in a cache file, and after that only files that changed are read again.
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Bump when what is kept for a session changes. */
const FORMAT = 1
/** With more files than this to read again, reading everything is as good. */
const MAX_CHANGED = 100

const [dist, sessionDir, cacheFile] = process.argv.slice(2)
const started = performance.now()
// Not pi's public entry point, which loads all of pi: some 1600 files against 100, and after a restart
// of the computer each one costs. The tests notice when an upgrade of pi moves these.
const load = (path) => import(pathToFileURL(join(dist, path)).href)
const [{ SessionManager }, { getSessionsDir }, { normalizePath }] = await Promise.all(
  ['core/session-manager.js', 'config.js', 'utils/paths.js'].map(load),
)
const { version } = JSON.parse(await readFile(join(dist, '..', 'package.json'), 'utf8'))
const loaded = performance.now()

/** The session files, found the way pi's `listAll` finds them. */
async function sessionFiles(root) {
  const inside = async (dir) => {
    try {
      return (await readdir(dir)).filter((name) => name.endsWith('.jsonl')).map((name) => join(dir, name))
    } catch {
      return []
    }
  }
  // A folder of one's own holds the files; pi's default has a folder per project.
  if (sessionDir) return inside(root)
  let entries = []
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  const projects = entries.filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
  return (await Promise.all(projects.map((entry) => inside(join(root, entry.name))))).flat()
}

// pi says "(no messages)" for a session without any typed text, such as one that began with an image.
const title = ({ name, firstMessage, messageCount }) =>
  name || (firstMessage === '(no messages)' ? (messageCount ? 'Untitled' : 'New session') : firstMessage)

const kept = (info) =>
  info?.cwd ? { dir: info.cwd, title: title(info).replace(/\s+/g, ' ').trim().slice(0, 120), modified: info.modified.getTime() } : null

async function readCache(root) {
  try {
    const cache = JSON.parse(await readFile(cacheFile, 'utf8'))
    return cache.format === FORMAT && cache.version === version && cache.root === root ? cache.files : null
  } catch {
    // None yet, or one that cannot be read: everything is read again.
    return null
  }
}

/** Has pi read copies of just these files, as it reads a folder of sessions. */
async function readSome(files) {
  const work = `${cacheFile}.reading`
  await rm(work, { recursive: true, force: true })
  await mkdir(work, { recursive: true })
  try {
    await Promise.all(
      files.map(async ({ path, atime, mtime }, at) => {
        try {
          const copy = join(work, `${at}.jsonl`)
          await copyFile(path, copy)
          await utimes(copy, atime, mtime)
        } catch {
          // Deleted since it was found.
        }
      }),
    )
    const read = new Map((await SessionManager.listAll(work)).map((info) => [basename(info.path), info]))
    return new Map(files.map(({ path }, at) => [path, read.get(`${at}.jsonl`)]))
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

const root = sessionDir ? normalizePath(sessionDir) : getSessionsDir()
const found = (
  await Promise.all(
    (await sessionFiles(root)).map(async (path) => {
      try {
        const { size, atime, mtime, mtimeMs } = await stat(path)
        return { path, size, atime, mtime, stamp: `${mtimeMs}:${size}` }
      } catch {
        return null
      }
    }),
  )
).filter(Boolean)
const scanned = performance.now()

const cache = await readCache(root)
const changed = cache ? found.filter(({ path, stamp }) => cache[path]?.stamp !== stamp) : found
const full = !cache || changed.length > MAX_CHANGED
let read = new Map()
if (full) read = new Map((await SessionManager.listAll(sessionDir || undefined)).map((info) => [info.path, info]))
else if (changed.length > 0) read = await readSome(changed)
const finished = performance.now()

const files = {}
for (const { path, stamp } of found) {
  files[path] = { stamp, session: full || read.has(path) ? kept(read.get(path)) : cache[path].session }
}
const sessions = Object.entries(files)
  .flatMap(([file, { session }]) => (session ? [{ file, ...session }] : []))
  .sort((a, b) => b.modified - a.modified)

try {
  await mkdir(dirname(cacheFile), { recursive: true })
  await writeFile(`${cacheFile}.tmp`, JSON.stringify({ format: FORMAT, version, root, files }))
  await rename(`${cacheFile}.tmp`, cacheFile)
} catch {
  // Without a cache the next listing reads everything, as this one could.
}

const stats = {
  files: found.length,
  bytes: found.reduce((sum, file) => sum + file.size, 0),
  read: full ? found.length : changed.length,
  full,
  loadMs: Math.round(loaded - started),
  scanMs: Math.round(scanned - loaded),
  readMs: Math.round(finished - scanned),
}
// Anything pi left open must not keep this process alive.
process.stdout.write(JSON.stringify({ sessions, root, stats }), () => process.exit(0))
