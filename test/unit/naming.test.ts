import { describe, expect, it } from 'vitest'
import { titleFrom } from '../../src/main/naming.ts'

describe('the title in pi’s answer', () => {
  it('is the first line, bare', () => {
    expect(titleFrom('修复导出乱码\n\nThat is my suggestion.')).toBe('修复导出乱码')
    expect(titleFrom('\n  Fix the CSV export  \r\n')).toBe('Fix the CSV export')
    expect(titleFrom('# “修复导出乱码”')).toBe('修复导出乱码')
    expect(titleFrom('- **"Fix the `export_notes` encoding"**')).toBe('Fix the export_notes encoding')
    expect(titleFrom('《三体》读后感')).toBe('《三体》读后感')
    expect(titleFrom('Rename __init__ and *args')).toBe('Rename __init__ and *args')
  })

  it('leaves out what a model thought first', () => {
    expect(titleFrom('<think>\nLet me see.\n</think>\n\nFix the export')).toBe('Fix the export')
    expect(titleFrom('reasoning without its opening tag</think>\nFix the export')).toBe('Fix the export')
    expect(titleFrom('<think>cut off before the answer')).toBeNull()
  })

  it('is none when the answer is empty or too long to be a title', () => {
    expect(titleFrom('')).toBeNull()
    expect(titleFrom(' \n ""\n')).toBeNull()
    expect(titleFrom('字'.repeat(80))).toHaveLength(80)
    expect(titleFrom('字'.repeat(81))).toBeNull()
  })
})
