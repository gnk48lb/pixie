import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportName, markdownOf, writeNew } from '../../src/main/export.ts'

describe('the exported file', () => {
  it('has the title, then what was said, with one answer under one heading', () => {
    const said = [
      { role: 'user', text: 'What is in here?', images: 0 },
      { role: 'assistant', text: 'Let me look.', images: 0 },
      { role: 'assistant', text: '', images: 0 },
      { role: 'assistant', text: '## Two files\n\n- a\n- b', images: 0 },
      { role: 'user', text: '', images: 1 },
      { role: 'user', text: 'and these', images: 2 },
    ] as const
    expect(markdownOf('A look around', [...said])).toBe(
      '# A look around\n\n' +
        '## User\n\nWhat is in here?\n\n' +
        '## Assistant\n\nLet me look.\n\n## Two files\n\n- a\n- b\n\n' +
        '## User\n\n*[image]*\n\n' +
        '## User\n\nand these\n\n*[2 images]*\n',
    )
  })

  it('is named by its day and title, whatever the title holds', () => {
    const at = new Date(2026, 0, 5, 23, 59).getTime()
    expect(exportName('只读测试B', at)).toBe('2026-01-05-只读测试B.md')
    expect(exportName('why does a/b <fail>?  "really": *|\\', at)).toBe('2026-01-05-why does a b fail really.md')
    expect(exportName('ends in dots ... ', at)).toBe('2026-01-05-ends in dots.md')
    expect(exportName('?/.', at)).toBe('2026-01-05-session.md')
    // Long ones are cut between characters.
    expect(exportName('🦀'.repeat(100), at)).toBe(`2026-01-05-${'🦀'.repeat(80)}.md`)
  })

  it('never goes over a file that is there', async () => {
    const root = mkdtempSync(join(tmpdir(), 'pincers-export-'))
    try {
      const dir = join(root, 'not yet')
      const first = await writeNew(dir, '2026-01-05-talk.md', 'one')
      const second = await writeNew(dir, '2026-01-05-talk.md', 'two')
      expect([first, second]).toEqual([join(dir, '2026-01-05-talk.md'), join(dir, '2026-01-05-talk (2).md')])
      expect([readFileSync(first, 'utf8'), readFileSync(second, 'utf8')]).toEqual(['one', 'two'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
