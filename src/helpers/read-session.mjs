// Prints what was said in one saved session, as JSON. Node runs this in a process of its own (see
// ../main/export.ts). It only reads: a file from an older pi is upgraded in memory, not on disk.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [dist, file] = process.argv.slice(2)
// The same few modules of pi as for the list (see list-sessions.mjs).
const { loadEntriesFromFile, migrateSessionEntries } = await import(
  pathToFileURL(join(dist, 'core/session-manager.js')).href
)

const entries = loadEntriesFromFile(file)
if (entries.length === 0) throw new Error('This file is not a pi session, or it is empty.')
migrateSessionEntries(entries)

// A session file is a tree, and pi carries on from the entry written last.
const byId = new Map()
let leaf
for (const entry of entries) {
  if (entry.type === 'session') continue
  byId.set(entry.id, entry)
  leaf = entry
}

const said = []
// The count ends a damaged file whose parents form a loop.
for (let entry = leaf, left = byId.size; entry && left > 0; entry = byId.get(entry.parentId), left--) {
  const { role, content } = (entry.type === 'message' && entry.message) || {}
  if (role !== 'user' && role !== 'assistant') continue
  const parts = typeof content === 'string' ? [{ type: 'text', text: content }] : content
  // An answer's texts have a tool call or thinking between them, so they are paragraphs of their own.
  const text = parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join(role === 'user' ? '' : '\n\n')
  said.push({ role, text, images: parts.filter((part) => part.type === 'image').length })
}

process.stdout.write(JSON.stringify(said.reverse()), () => process.exit(0))
