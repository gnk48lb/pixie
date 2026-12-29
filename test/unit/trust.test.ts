/** Pincers decides when to ask about a folder the way pi does, without pi's file locking. */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { hasTrustRequiringProjectResources, ProjectTrustStore } from '@earendil-works/pi-coding-agent'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasProjectResources, needsTrustQuestion, savedDecision } from '../../src/main/pi/trust.ts'
import { Store } from '../../src/main/store.ts'

let root: string
let home: string
let agent: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pincers-trust-')))
  home = join(root, 'home')
  agent = join(home, '.pi', 'agent')
  mkdirSync(agent, { recursive: true })
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function touch(path: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '{}')
}
const env = () => ({ HOME: home, PI_CODING_AGENT_DIR: agent })

it.each([
  ['nothing', [], false],
  ['a plain .pi folder', ['.pi/notes.txt'], false],
  ['project settings', ['.pi/settings.json'], true],
  ['project prompts', ['.pi/prompts/a.md'], true],
  ['a system prompt', ['.pi/APPEND_SYSTEM.md'], true],
  ['shared skills above', ['../.agents/skills/s/SKILL.md'], true],
])('matches pi on a folder with %s', (_label, files, expected) => {
  const project = join(root, 'work', 'project')
  mkdirSync(project, { recursive: true })
  for (const file of files) touch(join(project, file))
  expect(hasTrustRequiringProjectResources(project)).toBe(expected)
  expect(hasProjectResources(project, env())).toBe(expected)
})

it('does not count the user’s own shared skills', () => {
  touch(join(home, '.agents', 'skills', 's', 'SKILL.md'))
  const project = join(home, 'project')
  mkdirSync(project)
  expect(hasTrustRequiringProjectResources(project)).toBe(false)
  expect(hasProjectResources(project, env())).toBe(false)
})

describe('saved answers', () => {
  it('reads what pi saved, taking the nearest folder', () => {
    const project = join(root, 'work', 'project')
    mkdirSync(join(project, '.pi'), { recursive: true })
    touch(join(project, '.pi', 'settings.json'))
    expect(needsTrustQuestion(project, env())).toBe(true)

    new ProjectTrustStore(agent).set(join(root, 'work'), true)
    expect(savedDecision(project, agent)).toBe(true)
    new ProjectTrustStore(agent).set(project, false)
    expect(savedDecision(project, agent)).toBe(false)
    expect(needsTrustQuestion(project, env())).toBe(false)
  })

  it('does not ask when pi is set to always or never trust', () => {
    const project = join(root, 'project')
    touch(join(project, '.pi', 'settings.json'))
    writeFileSync(join(agent, 'settings.json'), '{"defaultProjectTrust":"never"}')
    expect(needsTrustQuestion(project, env())).toBe(false)
  })
})

describe('Pincers’ own data', () => {
  it('remembers recent folders and answers, and survives a broken file', () => {
    const file = join(root, 'data', 'pincers.json')
    const store = new Store(file)
    for (let n = 0; n < 10; n++) store.addRecent(join(root, `p${n}`))
    store.addRecent(join(root, 'p5'))
    store.setTrust(join(root, 'p5'), false)

    const again = new Store(file)
    expect(again.recents).toHaveLength(8)
    expect(again.recents[0]).toBe(join(root, 'p5'))
    expect(again.trustFor(join(root, 'p5'))).toBe(false)
    expect(again.trustFor(join(root, 'p6'))).toBeNull()

    writeFileSync(file, '{ not json')
    expect(new Store(file).recents).toEqual([])
  })
})
