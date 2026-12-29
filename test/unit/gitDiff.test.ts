import { describe, expect, it } from 'vitest'
import { parsePatch, parseRaw, unquotePath } from '../../src/shared/gitDiff.ts'

describe('reading what git prints', () => {
  it('takes apart raw entries, with both names of a rename', () => {
    const raw = [':100644 100644 1111111 2222222 M', 'a.txt', ':100644 100644 1111111 1111111 R100', '旧.txt', '新.txt', ':100644 100755 1111111 1111111 M', 'run.sh', ''].join('\0')
    expect(parseRaw(raw)).toEqual([
      { status: 'modified', modeChanged: false, path: 'a.txt' },
      { status: 'renamed', modeChanged: false, oldPath: '旧.txt', path: '新.txt' },
      { status: 'modified', modeChanged: true, path: 'run.sh' },
    ])
  })

  it('undoes quoted paths, including bytes written in octal', () => {
    expect(unquotePath('"a\\"b\\\\c\\t\\344\\270\\255.txt"')).toBe('a"b\\c\t中.txt')
    expect(unquotePath('plain name.txt')).toBe('plain name.txt')
  })

  it('numbers both sides of a hunk and skips the remark about a missing newline', () => {
    const patch = [
      'diff --git a/n.txt b/n.txt',
      'index 1111111..2222222 100644',
      '--- a/n.txt',
      '+++ b/n.txt',
      '@@ -2,2 +2,2 @@ heading',
      ' same',
      '-old\r',
      '\\ No newline at end of file',
      '+new',
      'diff --git a/logo.png b/logo.png',
      'Binary files a/logo.png and b/logo.png differ',
      '',
    ].join('\n')
    const files = parsePatch(patch)
    expect(files.get('n.txt')!.hunks).toEqual([
      {
        context: 'heading',
        lines: [
          { kind: 'context', number: '2', text: 'same' },
          { kind: 'remove', number: '3', text: 'old' },
          { kind: 'add', number: '3', text: 'new' },
        ],
      },
    ])
    expect(files.get('logo.png')).toEqual({ binary: true, hunks: [] })
  })
})
