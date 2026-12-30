import { describe, expect, it } from 'vitest'
import { createLineSplitter } from '../../src/main/pi/jsonl.ts'
import { piEnv } from '../../src/main/pi/env.ts'
import { stripAnsi } from '../../src/shared/ansi.ts'
import { parseChecklist } from '../../src/shared/checklist.ts'
import { formatAgo, formatCount, formatDateTime, formatElapsed, withoutAmounts } from '../../src/shared/format.ts'
import { diffCounts, displayPath, groupSummary, parseDiff, runningLabel, toolTitle } from '../../src/shared/tools.ts'

describe('record framing', () => {
  it('splits on LF only, across chunks that cut a character in half', () => {
    const lines: string[] = []
    const splitter = createLineSplitter((line) => lines.push(line))
    const bytes = Buffer.from('{"a":"中\u2028文"}\r\n{"b":1}\n{"c":2}')
    for (let at = 0; at < bytes.length; at += 3) splitter.push(bytes.subarray(at, at + 3))
    splitter.end()
    expect(lines).toEqual(['{"a":"中\u2028文"}', '{"b":1}', '{"c":2}'])
  })
})

describe('the environment pi gets', () => {
  it('drops what Electron and the dev server added and keeps the user’s own', () => {
    expect(piEnv({ PATH: 'p', ELECTRON_RENDERER_URL: 'u', VITE_X: '1', NODE_ENV: 'production' })).toEqual({
      PATH: 'p',
      NODE_ENV: 'production',
    })
    expect(piEnv({ PATH: 'p', NODE_ENV: 'development', NODE_ENV_ELECTRON_VITE: 'development' })).toEqual({ PATH: 'p' })
  })
})

describe('terminal codes', () => {
  it('removes colors, hyperlinks and control characters but keeps newlines', () => {
    expect(stripAnsi('\x1b[1;31mred\x1b[0m \x1b]8;;https://x.test\x07link\x1b]8;;\x07\r\n\tok\x00')).toBe(
      'red link\n\tok',
    )
  })
})

describe('checklists', () => {
  it('reads a widget made of boxes only', () => {
    expect(parseChecklist(['☑ one', '', '  ☐ two'])).toEqual([
      { done: true, text: 'one' },
      { done: false, text: 'two' },
    ])
    expect(parseChecklist(['Todo', '☐ two'])).toBeNull()
    expect(parseChecklist([''])).toBeNull()
  })
})

describe('tool titles', () => {
  it('prefers a description over the command', () => {
    expect(toolTitle('bash', { command: 'npm test', description: 'Run the tests' }, null)).toEqual({
      text: 'Run the tests',
      mono: false,
    })
    expect(toolTitle('bash', { command: 'cd x\nnpm test' }, null)).toEqual({ text: 'cd x …', mono: true })
  })

  it('shows paths relative to the project', () => {
    expect(displayPath('C:\\Work\\App\\src\\a.ts', 'c:\\work\\app')).toBe('src/a.ts')
    expect(displayPath('/home/me/app/a.ts', '/home/me/App')).toBe('/home/me/app/a.ts')
    expect(toolTitle('read', { path: '/p/src/a.ts' }, '/p').text).toBe('Read src/a.ts')
    expect(toolTitle('mystery', { query: 'x' }, null).text).toBe('mystery x')
  })

  it('summarizes a group', () => {
    const calls = [
      { name: 'read', args: { path: 'a' } },
      { name: 'bash', args: {} },
      { name: 'read', args: { path: 'a' } },
      { name: 'read', args: { path: 'b' } },
      { name: 'powershell', args: {} },
    ]
    expect(groupSummary(calls)).toBe('Read 2 files, ran 2 commands')
    expect(runningLabel([calls[1]!])).toBe('Running a command')
    expect(runningLabel(calls)).toBe('Running 5 tools')
  })
})

describe('diffs', () => {
  it('parses the lines of pi’s edit tool', () => {
    const diff = '  1 alpha\n- 2 beta\n+ 2 BETA\n     ...'
    expect(parseDiff(diff)).toMatchObject([
      { kind: 'context', number: '1', text: 'alpha' },
      { kind: 'remove', number: '2', text: 'beta' },
      { kind: 'add', number: '2', text: 'BETA' },
      { kind: 'context', text: '...' },
    ])
    expect(diffCounts(diff)).toEqual({ added: 1, removed: 1 })
  })
})

describe('numbers', () => {
  it('formats time and token counts', () => {
    expect([formatElapsed(999), formatElapsed(72_000), formatElapsed(3_725_000)]).toEqual(['0s', '1m 12s', '1h 2m 5s'])
    expect([formatCount(950), formatCount(1000), formatCount(12_345), formatCount(272_000)]).toEqual([
      '950',
      '1k',
      '12.3k',
      '272k',
    ])
  })
})

describe('how long ago', () => {
  it('is said in words, in the largest unit that fits', () => {
    const ago = (seconds: number) => formatAgo(seconds * 1000)
    const day = 86_400
    expect([ago(5), ago(60), ago(3599), ago(3600), ago(4 * day), ago(14 * day), ago(70 * day), ago(800 * day)]).toEqual(
      ['just now', '1 minute ago', '59 minutes ago', '1 hour ago', '4 days ago', '2 weeks ago', '2 months ago', '2 years ago'],
    )
  })
})

describe('a date and time', () => {
  it('is written in the given language, on a 24-hour clock', () => {
    const at = new Date(2026, 11, 28, 19, 33).getTime()
    expect(formatDateTime(at, 'zh-CN')).toBe('2026年12月28日 19:33')
    expect(formatDateTime(at, 'zh-TW')).toBe('2026年12月28日 19:33')
    expect(formatDateTime(at, 'en-US')).toBe('December 28, 2026 at 19:33')
  })
})

describe('status lines', () => {
  it('lose their money amounts and nothing else', () => {
    const line = '本轮 $0.00041 · 命中 91% · 入 5.0k / 出 210 · 本条消息 3 轮 $0.00130'
    expect(withoutAmounts(line)).toBe('本轮 · 命中 91% · 入 5.0k / 出 210 · 本条消息 3 轮')
    expect(withoutAmounts('累计 $1.20 · $0.5')).toBe('累计')
    expect(withoutAmounts('$12.50')).toBe('')
    for (const kept of ['preset:explore', 'verify:on  ·  $HOME', 'step $1a']) expect(withoutAmounts(kept)).toBe(kept)
  })
})
