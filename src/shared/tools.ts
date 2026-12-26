import type { ToolArgs } from './protocol.ts'

export type ToolKind = 'read' | 'command' | 'edit' | 'write' | 'search' | 'list' | 'other'

export function toolKind(name: string): ToolKind {
  switch (name) {
    case 'read':
      return 'read'
    case 'bash':
    case 'powershell':
      return 'command'
    case 'edit':
      return 'edit'
    case 'write':
      return 'write'
    case 'grep':
    case 'find':
      return 'search'
    case 'ls':
      return 'list'
    default:
      return 'other'
  }
}

export function stringArg(args: ToolArgs, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return null
}

/** Shows paths inside the project relative to it, with forward slashes. */
export function displayPath(path: string, projectDir: string | null): string {
  const normal = path.replace(/\\/g, '/')
  if (!projectDir) return normal
  const root = projectDir.replace(/\\/g, '/').replace(/\/+$/, '') + '/'
  // Windows paths are case-insensitive; a drive letter or UNC prefix tells us this is one.
  const windows = /^(?:[a-z]:|\/\/)/i.test(root)
  const inside = windows ? normal.toLowerCase().startsWith(root.toLowerCase()) : normal.startsWith(root)
  return inside ? normal.slice(root.length) : normal
}

export interface ToolTitle {
  text: string
  /** Commands and patterns are shown in the monospace font. */
  mono: boolean
}

export function toolTitle(name: string, args: ToolArgs, projectDir: string | null): ToolTitle {
  const described = stringArg(args, 'description')
  if (described) return { text: oneLine(described), mono: false }
  const path = stringArg(args, 'path', 'file_path')
  const shown = path ? displayPath(path, projectDir) : null
  switch (toolKind(name)) {
    case 'command': {
      const command = stringArg(args, 'command')
      return command ? { text: oneLine(command), mono: true } : { text: name, mono: false }
    }
    case 'read':
      return { text: `Read ${shown ?? ''}`.trim(), mono: false }
    case 'edit':
      return { text: `Edit ${shown ?? ''}`.trim(), mono: false }
    case 'write':
      return { text: `Write ${shown ?? ''}`.trim(), mono: false }
    case 'list':
      return { text: `List ${shown ?? '.'}`, mono: false }
    case 'search': {
      const pattern = stringArg(args, 'pattern', 'query')
      return { text: `${name === 'find' ? 'Find' : 'Search'} ${pattern ?? ''}`.trim(), mono: false }
    }
    default: {
      const first = Object.values(args).find((value): value is string => typeof value === 'string' && value !== '')
      return { text: first ? `${name} ${oneLine(first)}` : name, mono: false }
    }
  }
}

export function oneLine(text: string): string {
  const trimmed = text.trim()
  const end = trimmed.indexOf('\n')
  return end === -1 ? trimmed : `${trimmed.slice(0, end)} …`
}

interface Call {
  name: string
  args: ToolArgs
}

/** A group header such as `Read 2 files, ran 3 commands`. */
export function groupSummary(calls: Call[]): string {
  const order: ToolKind[] = []
  const byKind = new Map<ToolKind, Call[]>()
  for (const call of calls) {
    const kind = toolKind(call.name)
    if (!byKind.has(kind)) {
      byKind.set(kind, [])
      order.push(kind)
    }
    byKind.get(kind)!.push(call)
  }
  const text = order.map((kind) => phrase(kind, byKind.get(kind)!)).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// Reading one file twice is still one file.
function fileCount(calls: Call[]): number {
  const paths = new Set<string>()
  let unnamed = 0
  for (const call of calls) {
    const path = stringArg(call.args, 'path', 'file_path')
    if (path) paths.add(path)
    else unnamed += 1
  }
  return paths.size + unnamed
}

function counted(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('#', String(n))
}

function phrase(kind: ToolKind, calls: Call[]): string {
  switch (kind) {
    case 'read':
      return counted(fileCount(calls), 'read a file', 'read # files')
    case 'edit':
      return counted(fileCount(calls), 'edited a file', 'edited # files')
    case 'write':
      return counted(fileCount(calls), 'wrote a file', 'wrote # files')
    case 'command':
      return counted(calls.length, 'ran a command', 'ran # commands')
    case 'search':
      return counted(calls.length, 'searched once', 'searched # times')
    case 'list':
      return counted(calls.length, 'listed a folder', 'listed # folders')
    case 'other': {
      const names = new Set(calls.map((call) => call.name))
      return names.size === 1 && calls.length === 1 ? `used ${calls[0]!.name}` : `used ${calls.length} tools`
    }
  }
}

/** The header of a group while something in it is still running. */
export function runningLabel(calls: Call[]): string {
  const kinds = new Set(calls.map((call) => toolKind(call.name)))
  const n = calls.length
  if (kinds.size !== 1) return counted(n, 'Working', 'Running # tools')
  switch ([...kinds][0]!) {
    case 'command':
      return counted(n, 'Running a command', 'Running # commands')
    case 'read':
      return counted(n, 'Reading a file', 'Reading # files')
    case 'edit':
      return counted(n, 'Editing a file', 'Editing # files')
    case 'write':
      return counted(n, 'Writing a file', 'Writing # files')
    case 'search':
      return 'Searching'
    case 'list':
      return 'Listing a folder'
    case 'other':
      return counted(n, `Running ${calls[0]!.name}`, 'Running # tools')
  }
}

export interface DiffLine {
  kind: 'add' | 'remove' | 'context'
  number: string
  text: string
}

/** Parses the line diff pi's edit tool reports in `details.diff`. */
export function parseDiff(diff: string): DiffLine[] {
  return diff.split('\n').map((line) => {
    const match = /^([+\- ])(\s*\d*) ?(.*)$/.exec(line)
    if (!match) return { kind: 'context', number: '', text: line }
    const kind = match[1] === '+' ? 'add' : match[1] === '-' ? 'remove' : 'context'
    return { kind, number: match[2]!.trim(), text: match[3]! }
  })
}

export function diffCounts(diff: string): { added: number; removed: number } {
  const lines = parseDiff(diff)
  return {
    added: lines.filter((line) => line.kind === 'add').length,
    removed: lines.filter((line) => line.kind === 'remove').length,
  }
}
