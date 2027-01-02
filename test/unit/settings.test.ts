import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../../src/main/store.ts'
import { DEFAULT_LOOK, SCALES, stepScale, withLook } from '../../src/shared/settings.ts'

describe('the choices of the settings page', () => {
  it('takes only what is offered', () => {
    const chosen = { scale: 1.25, textSize: 17, width: 'wide' as const }
    expect(withLook(DEFAULT_LOOK, chosen)).toEqual(chosen)
    expect(withLook(chosen, { scale: 9, textSize: '17', width: 'toString' })).toEqual(chosen)
    expect(withLook(DEFAULT_LOOK, null)).toEqual(DEFAULT_LOOK)
  })

  it('steps the scale, and stays at either end', () => {
    expect(stepScale(1, 1)).toBe(1.1)
    expect(stepScale(1, -1)).toBe(0.9)
    expect(stepScale(SCALES.at(-1)!, 1)).toBe(SCALES.at(-1))
    expect(stepScale(SCALES[0]!, -1)).toBe(SCALES[0])
  })

  it('keeps them for the next start, and leaves out what it does not know', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pincers-store-'))
    const file = join(dir, 'pincers.json')
    try {
      const store = new Store(file)
      expect([store.look, store.titleModel, store.exportDir]).toEqual([DEFAULT_LOOK, undefined, undefined])
      store.look = { scale: 1.5, textSize: 18, width: 'full' }
      store.titleModel = { provider: 'mock', id: 'mock-mini' }
      const next = new Store(file)
      expect([next.look, next.titleModel]).toEqual([store.look, store.titleModel])
      next.titleModel = undefined
      expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('titleModel')

      writeFileSync(file, JSON.stringify({ look: { scale: 40 }, titleModel: { provider: 'mock' } }))
      const odd = new Store(file)
      expect([odd.look, odd.titleModel]).toEqual([DEFAULT_LOOK, undefined])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
