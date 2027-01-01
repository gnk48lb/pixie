import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Reminders } from '../../src/main/reminders.ts'
import type { SessionEvent } from '../../src/shared/protocol.ts'
import type { AssistantItem, Item, View } from '../../src/shared/view.ts'
import { createSandbox, type Sandbox } from './sandbox.ts'

let box: Sandbox
beforeEach(async () => {
  box = await createSandbox()
})
afterEach(async () => {
  await box.dispose()
})

const assistants = (view: View) => view.items.filter((item): item is AssistantItem => item.kind === 'assistant')
const texts = (view: View) =>
  assistants(view).flatMap((item) => item.blocks.flatMap((block) => (block?.kind === 'text' ? [block.text] : [])))
const users = (view: View) =>
  view.items.filter((item): item is Extract<Item, { kind: 'user' }> => item.kind === 'user').map((item) => item.text)
const toasts = (view: View) => view.toasts.map((toast) => toast.text)

/** What the reminders would say of these events, had each run among them taken just over a minute. */
function remindersOf(events: SessionEvent[]): string[] {
  const said: string[] = []
  const host = { focused: () => false, onScreen: () => null, show: ({ body }: { body: string }) => void said.push(body), withdraw: () => {} }
  const reminders = new Reminders(host, box.root)
  let now = 0
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  for (const event of events) {
    if (event.type === 'run-end') now += 61_000
    reminders.see('s1', event)
  }
  clock.mockRestore()
  return said
}

describe('a run', () => {
  it('streams thinking, a tool call and the reply', async () => {
    box.model.queue(
      { thinking: 'I should look first.', tools: [{ name: 'bash', args: { command: 'echo hello-from-bash' } }] },
      { text: '一切正常。 All good.' },
    )
    const run = await box.open()
    expect(run.view().info?.model).toMatchObject({ provider: 'mock', id: 'mock-model', imageInput: true })

    await run.session.send('Check the shell', [], 'steer')
    const view = await run.settled()

    expect(users(view)).toEqual(['Check the shell'])
    expect(assistants(view)[0]!.blocks.map((block) => block?.kind)).toEqual(['thinking', 'tool'])
    expect(texts(view)).toEqual(['一切正常。 All good.'])
    const [tool] = Object.values(view.tools)
    expect(tool).toMatchObject({ name: 'bash', status: 'done', args: { command: 'echo hello-from-bash' } })
    expect(tool!.output).toContain('hello-from-bash')
    expect(view.running).toBe(false)
    expect(view.finishedTokens).toBeGreaterThan(0)
    await run.until((latest) => (latest.info?.context?.tokens ?? 0) > 0)
    expect(run.events.filter((event) => event.type === 'assistant-delta').length).toBeGreaterThan(2)
  })

  it('reports the diff of an edit', async () => {
    writeFileSync(join(box.project, 'notes.txt'), 'alpha\nbeta\ngamma\n')
    box.model.queue({
      tools: [{ name: 'edit', args: { path: 'notes.txt', edits: [{ oldText: 'beta', newText: 'BETA' }] } }],
    })
    const run = await box.open()
    await run.session.send('Shout the second line', [], 'steer')
    const view = await run.settled()

    const [tool] = Object.values(view.tools)
    expect(tool!.status).toBe('done')
    expect(tool!.diff).toMatch(/^-\s*2 beta$/m)
    expect(tool!.diff).toMatch(/^\+\s*2 BETA$/m)
  })

  it('passes a pasted image to the model', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const run = await box.open()
    await run.session.send('What is this?', [{ data: png, mimeType: 'image/png' }], 'steer')
    const view = await run.settled()

    expect(view.items[0]).toMatchObject({ kind: 'user', images: [{ mimeType: 'image/png' }] })
    expect(JSON.stringify(box.model.requests[0])).toContain('data:image/png;base64,')
  })

  it('queues what is typed during a run and returns it on stop', async () => {
    box.model.queue({ text: 'word '.repeat(200), delayMs: 40 })
    const run = await box.open()
    await run.session.send('Write a lot', [], 'steer')
    await run.until((view) => texts(view).length > 0)
    expect(run.session.busy).toBe(true)

    await run.session.send('be shorter', [], 'steer')
    await run.session.send('then stop', [], 'followUp')
    await run.until((view) => view.queue.steering.length === 1 && view.queue.followUp.length === 1)
    expect(await run.session.stop()).toEqual(['be shorter', 'then stop'])

    const view = await run.settled()
    expect(view.running).toBe(false)
    expect(run.session.busy).toBe(false)
    expect(view.queue).toEqual({ steering: [], followUp: [] })
    expect(assistants(view).at(-1)!.aborted).toBe(true)
    expect(users(view)).toEqual(['Write a lot'])
  })

  it('gives the reminders what tells an extension’s abort from the person’s Stop', async () => {
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'echo over-budget > made.txt' } }] })
    const run = await box.open()
    await run.session.send('Spend it all', [], 'steer')
    await run.settled()
    expect(existsSync(join(box.project, 'made.txt'))).toBe(false)
    expect(remindersOf(run.events)).toEqual(['Aborted after 1m 1s'])

    const from = run.events.length
    box.model.queue({ text: 'word '.repeat(200), delayMs: 40 })
    await run.session.send('Write a lot', [], 'steer')
    await run.until((view) => texts(view).some((text) => text.startsWith('word')))
    await run.session.stop()
    await run.settled()
    const stopped = run.events.slice(from)
    expect(stopped.filter((event) => event.type === 'run-end')).toEqual([{ type: 'run-end', aborted: true }])
    expect(remindersOf(stopped)).toEqual([])
  })

  it('delivers a steering message while the run is going', async () => {
    box.model.queue({ text: 'word '.repeat(40), delayMs: 25 }, { text: 'Shorter.' })
    const run = await box.open()
    await run.session.send('Write a lot', [], 'steer')
    await run.until((view) => texts(view).length > 0)
    await run.session.send('be shorter', [], 'steer')

    const view = await run.settled()
    expect(users(view)).toEqual(['Write a lot', 'be shorter'])
    expect(texts(view).at(-1)).toBe('Shorter.')
  })
})

describe('extension dialogs', () => {
  it('lets the person refuse a command', async () => {
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'echo danger > made.txt' } }] })
    const run = await box.open()
    await run.session.send('Do it', [], 'steer')
    const asked = await run.until((view) => view.dialogs.length === 1)
    const dialog = asked.dialogs[0]!
    expect(dialog).toMatchObject({ method: 'select', options: [{ label: 'Allow once' }, { label: 'Deny' }] })

    // Only an offered choice reaches the extension.
    run.session.answerDialog(dialog.id, { value: 'Allow everything' })
    run.session.answerDialog(dialog.id, { confirmed: true })
    expect(run.view().dialogs).toHaveLength(1)
    run.session.answerDialog(dialog.id, { value: 'Deny' })

    const view = await run.settled()
    expect(view.dialogs).toEqual([])
    const [tool] = Object.values(view.tools)
    expect(tool!.status).toBe('error')
    expect(tool!.output).toContain('The user denied this command.')
    expect(existsSync(join(box.project, 'made.txt'))).toBe(false)
  })

  it('runs the command once it is allowed', async () => {
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'echo danger > made.txt' } }] })
    const run = await box.open()
    await run.session.send('Do it', [], 'steer')
    const asked = await run.until((view) => view.dialogs.length === 1)
    run.session.answerDialog(asked.dialogs[0]!.id, { value: 'Allow once' })
    await run.settled()
    expect(readFileSync(join(box.project, 'made.txt'), 'utf8').trim()).toBe('danger')
  })

  it('refuses an open dialog when the run is stopped', async () => {
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'echo danger > made.txt' } }] })
    const run = await box.open()
    await run.session.send('Do it', [], 'steer')
    await run.until((view) => view.dialogs.length === 1)
    await run.session.stop()

    const view = await run.settled()
    expect(view.dialogs).toEqual([])
    expect(existsSync(join(box.project, 'made.txt'))).toBe(false)
  })

  it('answers input, confirm and editor dialogs from commands', async () => {
    const run = await box.open()
    const commands = await run.session.commands()
    expect(commands.map((command) => command.name)).toEqual(
      expect.arrayContaining(['ask-input', 'ask-confirm', 'ask-editor', 'plan-demo']),
    )

    const answer = async (command: string, reply: Parameters<typeof run.session.answerDialog>[1], toast: string) => {
      // The command only returns once its dialog is answered.
      const sent = run.session.send(command, [], 'steer')
      const asked = await run.until((view) => view.dialogs.length === 1)
      run.session.answerDialog(asked.dialogs[0]!.id, reply)
      await sent
      await run.until((view) => toasts(view).includes(toast))
    }
    await answer('/ask-input', { value: 'feature/pincers' }, 'input: feature/pincers')
    await answer('/ask-confirm', { confirmed: true }, 'confirmed: true')
    await answer('/ask-editor', { cancelled: true }, 'editor: (cancelled)')
    expect(box.model.requests).toEqual([])
  })

  it('shows status lines and widgets', async () => {
    const run = await box.open()
    await run.session.send('/plan-demo', [], 'steer')
    const view = await run.until((latest) => 'plan-todos' in latest.widgets)
    expect(view.statuses).toEqual({ plan: '📋 1/3' })
    expect(view.widgets['plan-todos']).toEqual({
      lines: ['☑ Read the code', '☐ Add the option', '☐ Run the tests'],
      placement: 'above',
    })
  })
})

describe('sessions', () => {
  it('replays a saved session after a restart', async () => {
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'echo remembered' } }] }, { text: 'Noted.' })
    const first = await box.open()
    await first.session.send('Remember this', [], 'steer')
    const live = await first.settled()
    await first.session.close()
    const file = first.session.sessionFile!
    expect(existsSync(file)).toBe(true)

    const second = await box.open(['--session', file])
    await second.session.loadHistory()
    const replayed = second.view()
    expect(users(replayed)).toEqual(users(live))
    expect(texts(replayed)).toEqual(texts(live))
    const [tool] = Object.values(replayed.tools)
    expect(tool).toMatchObject({ name: 'bash', status: 'done' })
    expect(tool!.output).toContain('remembered')
    expect(replayed.running).toBe(false)
  })

  it('follows an extension command that moves pi to another session', async () => {
    const run = await box.open()
    await run.session.send('Hello', [], 'steer')
    await run.settled()
    const before = run.session.sessionFile
    await run.session.send('/fresh', [], 'steer')
    expect(run.session.sessionFile).not.toBe(before)
    expect(run.view().items).toEqual([])
    expect(run.view().loading).toBe(false)
  })

  it('replays what compaction took out of the context', async () => {
    writeFileSync(
      join(box.agent, 'settings.json'),
      JSON.stringify({ defaultProvider: 'mock', defaultModel: 'mock-model', compaction: { keepRecentTokens: 1 } }),
    )
    box.model.queue({ text: 'First answer.' }, { text: 'Second answer.' }, { text: 'A summary.' })
    const first = await box.open()
    await first.session.send('The first question', [], 'steer')
    await first.settled()
    await first.session.send('The second question', [], 'steer')
    await first.settled()
    await first.session.send('/squash', [], 'steer')
    await first.until((_view, events) => events.some((event) => event.type === 'compaction' && event.phase === 'end'))
    await first.session.close()

    const second = await box.open(['--session', first.session.sessionFile!])
    await second.session.loadHistory()
    expect(users(second.view())).toEqual(['The first question', 'The second question'])
    expect(second.view().items).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'Context compacted' }))

    // The model no longer gets the first question, so only the session file still has it.
    box.model.queue({ text: 'Third answer.' })
    await second.session.send('The third question', [], 'steer')
    await second.until((view) => texts(view).includes('Third answer.'))
    const sent = JSON.stringify(box.model.requests.at(-1))
    expect(sent).toContain('A summary.')
    expect(sent).not.toContain('The first question')
  })

  it('switches model and thinking level for the session', async () => {
    const run = await box.open()
    const { models, levels } = await run.session.models()
    expect(models.map((model) => model.id)).toEqual(expect.arrayContaining(['mock-model', 'mock-mini']))
    expect(Object.keys(models[0]!).sort()).toEqual(['contextWindow', 'id', 'name', 'provider'])
    expect(levels).toContain('low')

    await run.session.setModel('mock', 'mock-mini')
    await run.session.setThinkingLevel('low')
    const info = run.events.findLast((event) => event.type === 'info')!
    expect(info).toMatchObject({ info: { model: { id: 'mock-mini' }, thinkingLevel: 'low' } })
    await expect(run.session.setModel('mock', 'nothing')).rejects.toThrow()
  })

  it('reports when pi cannot start', async () => {
    const run = await box.open()
    const second = box.open(['--session', join(box.root, 'missing', 'nothing.jsonl'), '--no-such-flag'])
    await expect(second).rejects.toThrow(/pi exited/)
    expect(run.view().exit).toBeNull()
  })
})
