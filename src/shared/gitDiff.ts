/** Reads what git prints about a diff. Pure, so it can be tested without a repository. */
import type { DiffHunk } from './protocol.ts'
import type { DiffLine } from './tools.ts'

export interface PatchFile {
  binary: boolean
  hunks: DiffHunk[]
}

export interface RawEntry {
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  /** The file mode changed, such as a script made executable. */
  modeChanged: boolean
  path: string
  oldPath?: string
}

/** The entries of `git diff-index --raw -z`. */
export function parseRaw(output: string): RawEntry[] {
  const fields = output.split('\0')
  const entries: RawEntry[] = []
  for (let at = 0; at + 1 < fields.length; ) {
    // `:100644 100755 <sha> <sha> M`, then the path, or both paths of a rename.
    const [oldMode, newMode, , , code = ''] = fields[at]!.slice(1).split(' ')
    const modeChanged = oldMode !== newMode
    if (code.startsWith('R') || code.startsWith('C')) {
      entries.push({ status: 'renamed', modeChanged, oldPath: fields[at + 1]!, path: fields[at + 2]! })
      at += 3
    } else {
      const status = code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified'
      entries.push({ status, modeChanged, path: fields[at + 1]! })
      at += 2
    }
  }
  return entries
}

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }

/** Undoes the C-style quoting git puts around a path with quotes, backslashes or control characters. */
export function unquotePath(path: string): string {
  if (path.length < 2 || !path.startsWith('"') || !path.endsWith('"')) return path
  const encoder = new TextEncoder()
  const bytes: number[] = []
  for (const [part] of path.slice(1, -1).matchAll(/\\[0-7]{3}|\\.|[^\\]+/g)) {
    if (!part.startsWith('\\')) bytes.push(...encoder.encode(part))
    else if (part.length === 4) bytes.push(parseInt(part.slice(1), 8))
    else bytes.push(ESCAPES[part[1]!] ?? part.charCodeAt(1))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** The path after `---` or `+++`; null for the side that does not exist. */
function sidePath(text: string, prefix: 'a/' | 'b/'): string | null {
  // git ends a path containing spaces with a tab.
  const path = unquotePath(text.replace(/\t$/, ''))
  if (path === '/dev/null') return null
  return path.startsWith(prefix) ? path.slice(prefix.length) : path
}

/** From `a/<path> b/<path>`, for files nothing else names. Those were not renamed: both sides match. */
function headerPath(header: string): string {
  if (header.startsWith('"')) {
    const quoted = /^"(?:\\.|[^"\\])*"/.exec(header)
    return unquotePath(quoted ? quoted[0] : header).slice(2)
  }
  return header.slice(2, (header.length - 1) / 2)
}

/** The files of `git diff-index -p` with `a/` and `b/` prefixes, by their new path. */
export function parsePatch(patch: string): Map<string, PatchFile> {
  const files = new Map<string, PatchFile>()
  const lines = patch.split('\n')
  let at = 0
  while (at < lines.length) {
    if (!lines[at]!.startsWith('diff --git ')) {
      at++
      continue
    }
    const header = lines[at++]!.slice('diff --git '.length)
    let renamed: string | null = null
    let added: string | null = null
    let removed: string | null = null
    let binary = false
    for (; at < lines.length && !/^(@@|diff --git )/.test(lines[at]!); at++) {
      const line = lines[at]!
      if (line.startsWith('rename to ')) renamed = unquotePath(line.slice('rename to '.length))
      else if (line.startsWith('+++ ')) added = sidePath(line.slice(4), 'b/')
      else if (line.startsWith('--- ')) removed = sidePath(line.slice(4), 'a/')
      else if (line.startsWith('Binary files ') || line === 'GIT binary patch') binary = true
    }
    const path = renamed ?? added ?? removed ?? headerPath(header)
    const hunks: DiffHunk[] = []
    while (at < lines.length) {
      const range = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(lines[at]!)
      if (!range) break
      let [oldNumber, newNumber] = [Number(range[1]), Number(range[3])]
      let [oldLeft, newLeft] = [Number(range[2] ?? 1), Number(range[4] ?? 1)]
      const rows: DiffLine[] = []
      for (at++; at < lines.length && (oldLeft > 0 || newLeft > 0 || lines[at]!.startsWith('\\')); at++) {
        const line = lines[at]!
        const text = line.slice(1).replace(/\r$/, '')
        // `\ No newline at end of file` is a remark, not a line of the file.
        if (line.startsWith('\\')) continue
        if (line.startsWith('+')) {
          rows.push({ kind: 'add', number: String(newNumber++), text })
          newLeft--
        } else if (line.startsWith('-')) {
          rows.push({ kind: 'remove', number: String(oldNumber++), text })
          oldLeft--
        } else {
          rows.push({ kind: 'context', number: String(newNumber++), text })
          oldNumber++
          oldLeft--
          newLeft--
        }
      }
      hunks.push({ context: range[5]!.replace(/\r$/, ''), lines: rows })
    }
    // A file that became a link, or the reverse, comes as a removal and an addition.
    const before = files.get(path)
    files.set(path, before ? { binary: before.binary || binary, hunks: [...before.hunks, ...hunks] } : { binary, hunks })
  }
  return files
}
