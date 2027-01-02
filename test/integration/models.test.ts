/** The models offered for naming sessions, listed by a real pi without extensions. */
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { listModels } from '../../src/main/models.ts'
import { createSandbox, piCli, type Sandbox } from './sandbox.ts'

let box: Sandbox
beforeEach(async () => {
  box = await createSandbox()
})
afterEach(async () => {
  await box.dispose()
})

const list = (cli = piCli) =>
  listModels({ launch: { node: process.execPath, cli }, env: box.env, cwd: join(box.root, 'pincers-data') })

it('lists the models of the config, without their keys and addresses', async () => {
  expect(await list()).toEqual([
    { provider: 'mock', id: 'mock-model', name: 'Mock Model', contextWindow: expect.any(Number) },
    { provider: 'mock', id: 'mock-mini', name: 'Mock Mini', contextWindow: 64000 },
  ])
})

it('says why when pi cannot answer', async () => {
  await expect(list(join(box.root, 'no-such-cli.js'))).rejects.toThrow(/\S/)
})
