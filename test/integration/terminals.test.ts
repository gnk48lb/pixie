import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Terminals } from '../../src/main/terminals.ts'
import { createSandbox, piCli, repo, type Sandbox } from './sandbox.ts'

let box: Sandbox
beforeAll(async () => {
  box = await createSandbox()
})
afterAll(() => box.dispose())

function start() {
  const printed = new Map<string, string>()
  const ended: string[] = []
  const terminals = new Terminals({
    launch: () => ({ node: process.execPath, cli: piCli }),
    shimDir: () => resolve(repo, 'src/shim'),
    env: () => ({ ...box.env, SHELL: '/bin/sh' }),
    output: (id, data) => printed.set(id, (printed.get(id) ?? '') + data),
    exit: (id) => ended.push(id),
  })
  return { terminals, printed, ended }
}

const soon = { timeout: 40_000, interval: 100 }

describe('Terminals', () => {
  it('runs one shell per folder, where `pi` is the one that comes with Pincers', async () => {
    const { terminals, printed } = start()
    const first = terminals.open(box.project, 100, 30)
    expect(first.started).toBe(true)
    expect(terminals.open(box.project, 120, 40)).toMatchObject({ id: first.id, started: false })
    terminals.write(first.id, 'pi --version\r')
    await expect.poll(() => printed.get(first.id) ?? '', soon).toContain('1.12.0')
    await terminals.closeAll()
  })

  it('says when a shell ends and starts another on the next call', async () => {
    const { terminals, ended } = start()
    const { id } = terminals.open(box.project, 80, 24)
    terminals.write(id, 'exit\r')
    await expect.poll(() => ended, soon).toEqual([id])
    terminals.resize(id, 90, 30)
    expect(terminals.open(box.project, 80, 24).started).toBe(true)
    await terminals.closeAll()
  })
})
