/**
 * The whole app: Electron, the built page, the bundled pi and the mock model. All content is made up;
 * the screenshots are published by CI.
 *
 * Set PINCERS_E2E_APP to the path of a packaged Pincers executable to run the same tests against it.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { createSandbox, type Sandbox, SETTINGS } from '../integration/sandbox.ts'

// No trailing separator: on Windows, Playwright quotes arguments without escaping a final backslash,
// which then swallows the rest of the command line and Electron never starts.
const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const shots = join(repo, 'test-results', 'screenshots')
// A 24×16 block of one color.
const png =
  'iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAIAAACDRijCAAAAGklEQVR42mN409VGFcQwatCoQaMGjRpEGQIAU3X6H4ROQ1YAAAAASUVORK5CYII='

let box: Sandbox
let app: ElectronApplication
let page: Page
let problems: string[]

const exporter = [
  'import csv',
  '',
  'def export_notes(notes, out):',
  '    with open(out, "w", encoding="utf-8") as f:',
  '        writer = csv.DictWriter(f, fieldnames=["title", "body"])',
  '        writer.writerows(notes)',
  '',
].join('\n')

test.beforeEach(async () => {
  box = await createSandbox()
  // A name with spaces and Chinese characters, like many real folders.
  box.project = join(box.root, '笔记工具 notes')
  mkdirSync(join(box.project, 'src'), { recursive: true })
  writeFileSync(join(box.project, 'src', 'export.py'), exporter)

  problems = []
  await launch()
})

/** Starts Pincers. Its data folder stays the same within a test, as it does for someone who reopens it. */
async function launch(): Promise<void> {
  const packaged = process.env.PINCERS_E2E_APP
  const flags = [`--user-data-dir=${join(box.root, 'user-data')}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]
  app = await _electron.launch({
    ...(packaged ? { executablePath: packaged, args: flags } : { args: [repo, ...flags] }),
    env: { ...(box.env as Record<string, string>), PINCERS_NODE: process.execPath },
    // Shorter than the test timeout, so a failed start reports what Electron printed.
    timeout: 60_000,
  })
  await app.evaluate(({ dialog, shell }, dir) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (url) => void opened.push(url)
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, box.project)
  page = await app.firstWindow()
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  // A common laptop with a large display scale; the screenshots show what fits there.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 640))
  // Screenshots need a shown window.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())).toBe(true)
}

test.afterEach(async () => {
  await app.close()
  await box.dispose()
  expect(problems).toEqual([])
})

// A command that runs on until it is stopped. Not `sleep`: on Windows, pi cannot kill the one that
// comes with Git Bash, and the left-over process holds the test's pipes until it is done.
const busyFor = (seconds: number) => `node -e "setTimeout(() => {}, ${seconds * 1000})"`
const message = () => page.getByRole('textbox', { name: 'Message' })
// The session list and the title bar repeat first messages, so text is looked up where it is meant.
const conversation = () => page.getByRole('main')
const sessions = () => page.getByRole('navigation', { name: 'Sessions' })
const newSessionButton = () => sessions().getByRole('button', { name: 'New session' }).first()
const shot = (name: string) => page.screenshot({ path: join(shots, `${name}.png`) })
/** Playwright's own screenshots are cut off when the window is zoomed; Electron's are not. */
async function shotZoomed(name: string): Promise<void> {
  // Until the page has drawn at its new zoom, the last frame is the old one.
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))))
  const data = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'),
  )
  writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'))
}

async function openProject(): Promise<void> {
  await page.getByRole('button', { name: 'Open a project folder' }).click()
  await expect(page.getByText('Mock Model · mock')).toBeVisible({ timeout: 40_000 })
}

async function say(text: string): Promise<void> {
  await message().fill(text)
  await message().press('Enter')
}

test('a conversation with tool calls', async () => {
  await expect(page.getByRole('button', { name: 'Open a project folder' })).toBeVisible()
  await shot('1-start')
  await openProject()
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible()

  box.model.queue(
    {
      thinking: '先看导出代码是怎么写文件的。',
      tools: [
        { name: 'read', args: { path: 'src/export.py' } },
        { name: 'bash', args: { command: 'grep -n "encoding=" src/export.py', description: '查找写文件时用的编码' } },
      ],
    },
    { tools: [{ name: 'edit', args: { path: 'src/export.py', edits: [{ oldText: 'encoding="utf-8"', newText: 'encoding="utf-8-sig", newline=""' }] } }] },
    {
      text: [
        '## 原因：文件是 UTF-8，但开头没有 BOM',
        '',
        '`export_notes()` 按 `utf-8` 写出 CSV。中文 Windows 上的 Excel 找不到 BOM 时会按系统编码去读。改动在 `src/export.py`：',
        '',
        '- `encoding="utf-8"` 改成 `encoding="utf-8-sig"`',
        '- 补上 `newline=""`，避免多出空行',
        '',
        '```python',
        'with open(out, "w", encoding="utf-8-sig", newline="") as f:',
        '    writer = csv.DictWriter(f, fieldnames=FIELDS)',
        '```',
        '',
        '说明见 [Python 文档](https://docs.python.org/3/library/csv.html)。',
        '',
        '<img src=x onerror="window.injected = true"> ![远程图片](https://example.com/pixel.png) [脚本链接](javascript:alert(1))',
      ].join('\n'),
    },
  )
  await say('导出的 CSV 用 Excel 打开，中文全是乱码，帮我查一下原因并修掉。')

  await expect(page.getByRole('heading', { name: '原因：文件是 UTF-8，但开头没有 BOM' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0)
  const group = page.getByRole('button', { name: 'Read a file, ran a command, edited a file' })
  await expect(group).toBeVisible()
  await expect(page.getByText(/in · .* out/)).toBeVisible()
  await shot('2-conversation')

  await group.click()
  await page.getByRole('button', { name: '查找写文件时用的编码' }).click()
  await page.getByRole('button', { name: /Edit src\/export.py/ }).click()
  await expect(page.getByText('with open(out, "w", encoding="utf-8-sig", newline="") as f:').first()).toBeVisible()
  await shot('3-tools')

  // Model output is untrusted: no markup is interpreted, no image fetched, and only web links open.
  expect(await page.evaluate(() => 'injected' in window)).toBe(false)
  await expect(page.locator('main img')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '脚本链接' })).toHaveCount(0)
  await expect(page.locator('.markdown :not(pre) > code').first()).toHaveCSS('font-family', /^Consolas, "Microsoft YaHei UI"/)
  const before = page.url()
  await page.getByRole('link', { name: 'Python 文档' }).click()
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened))
    .toEqual(['https://docs.python.org/3/library/csv.html'])
  expect(page.url()).toBe(before)
})

test('checklist, confirmation, steering and stop', async () => {
  await openProject()

  await say('/plan-demo')
  await expect(page.getByRole('list', { name: 'Tasks' })).toContainText('Add the option')

  box.model.queue({
    tools: [{ name: 'bash', args: { command: 'echo "git push origin fix/csv-bom (danger)"', description: '推送分支 fix/csv-bom' } }],
  })
  box.model.queue({ text: '已经推送。' })
  await say('改好了就推送。')
  await expect(page.getByRole('group', { name: 'Run this command?' })).toBeVisible()
  await expect(page.getByText('Waiting for your answer')).toBeVisible()
  await shot('4-confirm')
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.getByText('已经推送。')).toBeVisible()

  box.model.queue({ text: '好，先跑全部测试。', tools: [{ name: 'bash', args: { command: busyFor(20), description: '跑全部测试' } }] })
  await say('再跑一遍全部测试。')
  // A group of calls opens only when asked to, and then stays open. At work it is headed by the call under
  // way, so the header and the row under it read the same.
  const group = page.getByTestId('group-header').filter({ hasText: '跑全部测试' })
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  await group.click()
  const call = page.getByTestId('group-row').filter({ hasText: '跑全部测试' })
  await expect(call).toBeVisible()
  // The run's one timer is on the group that is running, and not at the end of the conversation too.
  await expect(group).toContainText(/\d+s/)
  await expect(group.getByTestId('roses')).toBeVisible()
  await expect(page.getByRole('status')).not.toContainText(/\d+s/)
  await say('表头也改成中文')
  await expect(page.getByText('Queued · steer')).toBeVisible()
  await shot('5-running')

  await message().press('Escape')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await expect(message()).toHaveValue('表头也改成中文')
  await expect(page.getByText('Queued · steer')).toHaveCount(0)
  await expect(call).toBeVisible()
})

test('the command menu and image attachments', async () => {
  await openProject()

  await message().pressSequentially('/')
  const menu = page.getByRole('listbox', { name: 'Commands' })
  await expect(menu).toContainText('/ask-input')
  await shot('6-commands')
  await message().pressSequentially('ask-e')
  await message().press('Tab')
  await expect(message()).toHaveValue('/ask-editor ')
  await expect(menu).toHaveCount(0)

  await message().fill('')
  await page.locator('input[type=file]').setInputFiles({ name: 'screen.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByRole('img', { name: 'Attachment' })).toBeVisible()
  // Pasting adds a second one.
  await message().evaluate((element, data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
    const clipboard = new DataTransfer()
    clipboard.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }))
  }, png)
  await expect(page.getByRole('img', { name: 'Attachment' })).toHaveCount(2)
  await message().press('Shift+Enter')
  await message().pressSequentially('这两张图里是什么？')
  await message().press('Enter')

  await expect(page.getByRole('img', { name: 'Attached image' })).toHaveCount(2)
  await expect(page.getByText('Done.')).toBeVisible()
  await expect(message()).toHaveValue('')
})

test('offers to restart a pi that crashed, and picks the conversation back up', async () => {
  await openProject()
  box.model.queue({ text: '记住了。' })
  await say('记住这句话。')
  await expect(page.getByText('记住了。')).toBeVisible()

  await say('/crash')
  const card = page.getByRole('alert').filter({ hasText: 'pi stopped unexpectedly' })
  await expect(card).toContainText('exit code 3')
  await expect(card).toContainText('fixture: simulated crash')
  await card.getByRole('button', { name: 'Restart' }).click()

  await expect(card).toHaveCount(0)
  await expect(conversation().getByText('记住这句话。')).toBeVisible()
  await expect(conversation().getByText('记住了。')).toBeVisible()
  await say('还在吗？')
  await expect(page.getByText('Done.')).toBeVisible()
  // The restarted pi sends the earlier exchange to the model again.
  expect(JSON.stringify(box.model.requests.at(-1))).toContain('记住这句话。')
})

test('keeps sessions running side by side, and asks before closing on one', async () => {
  await openProject()
  // Answers every later question with the same button and records what was asked.
  const answer = (response: number) =>
    app.evaluate(({ dialog }, choice) => {
      const asked: string[] = []
      Object.assign(globalThis, { asked })
      dialog.showMessageBox = async (...args: unknown[]) => {
        asked.push((args.at(-1) as { message: string }).message)
        return { response: choice, checkboxChecked: false }
      }
    }, response)
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)
  const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  const running = page.getByTestId('group-header').filter({ hasText: '跑全部测试' })

  await answer(1) // Keep working
  box.model.queue({ tools: [{ name: 'bash', args: { command: busyFor(40), description: '跑全部测试' } }] })
  await say('跑一遍全部测试。')
  await expect(running).toBeVisible()

  // A second session starts next to it without interrupting anything.
  await newSessionButton().click()
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible()
  await expect(running).toHaveCount(0)
  box.model.queue({ text: '表头在第 3 行。' })
  await say('表头是在哪里写的？')
  await expect(conversation().getByText('表头在第 3 行。')).toBeVisible()
  const first = sessions().getByRole('button', { name: /跑一遍全部测试/ })
  await expect(first.getByRole('img', { name: 'Running' })).toBeVisible()
  await shot('7-sidebar')

  // What was typed stays with its session.
  await message().fill('先放着')
  await first.click()
  await expect(running).toBeVisible()
  await expect(message()).toHaveValue('')
  await sessions().getByRole('button', { name: /表头是在哪里写的/ }).click()
  await expect(message()).toHaveValue('先放着')

  // The list filters, and can be put away.
  await page.getByRole('searchbox', { name: 'Search sessions' }).fill('表头')
  await expect(first).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search sessions' }).fill('')

  // A question in a session that is not on screen shows, also with the list put away.
  await say('/ask-confirm')
  const question = page.getByRole('group', { name: 'Delete the build folder?' })
  await expect(question).toBeVisible()
  await first.click()
  await page.getByRole('button', { name: 'Toggle sidebar' }).click()
  await expect(sessions()).toHaveCount(0)
  await page.getByRole('button', { name: /another session is waiting/ }).click()
  await sessions().getByRole('button', { name: /表头是在哪里写的/ }).click()
  await page.getByRole('button', { name: 'No', exact: true }).click()
  await expect(question).toHaveCount(0)

  // A run that is not on screen still counts.
  await closeWindow()
  await expect.poll(asked).toEqual(['Close Pincers?'])
  await first.click()
  await expect(running).toBeVisible()

  await answer(0) // Stop and close
  const exited = app.waitForEvent('close')
  await closeWindow()
  await exited
})

test('keeps the roses and the timer on a group from a call that finished to the next reply', async () => {
  await openProject()
  // No description, so the command itself heads the group, too long for one line. "(danger)" asks first.
  const command = `echo done # (danger) ${'很长的说明 '.repeat(20)}`
  box.model.queue({ tools: [{ name: 'bash', args: { command } }] })
  // Holds the reply that follows the call, long enough to look at the time between the two.
  box.model.queue({ text: '跑完了。', delayMs: 5000 })
  await say('跑一下。')
  const header = page.getByTestId('group-header')
  const title = header.getByText(/^echo done/)
  const oneLine = async () => expect((await header.boundingBox())!.height).toBeLessThan(34)

  // While the question is open nothing shimmers, and the long title gives way to what stands after it.
  await expect(header).toContainText('Waiting for your answer')
  await expect(header.locator('.shimmer')).toHaveCount(0)
  await expect(header).toContainText(/\d+s/)
  expect(await title.evaluate((span) => span.scrollWidth > span.clientWidth)).toBe(true)
  await oneLine()
  await page.getByRole('button', { name: 'Allow once' }).click()

  // pi has sent the result back and has no reply yet.
  await expect.poll(() => box.model.requests.length).toBe(2)
  await expect(title).toHaveClass(/shimmer/)
  await expect(header.getByTestId('roses')).toBeVisible()
  await expect(header).toContainText(/\d+s/)
  await expect(page.getByRole('status')).not.toContainText(/\d+s/)
  await oneLine()
  await shot('20-between')

  await expect(conversation().getByText('跑完了。')).toBeVisible()
  await expect(header).toHaveText('Ran a command')
  await expect(header.getByTestId('roses')).toHaveCount(0)
})

test('lists saved sessions after a restart and reopens one with its history', async () => {
  await openProject()
  box.model.queue(
    { tools: [{ name: 'read', args: { path: 'src/export.py' } }] },
    { text: '用的是 `utf-8`，没有 BOM。' },
  )
  await say('导出用的什么编码？')
  await expect(conversation().getByText('没有 BOM。')).toBeVisible()
  // Quitting in the middle of a run would ask first.
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await app.close()

  await launch()
  const group = sessions().getByRole('region', { name: '笔记工具 notes' })
  // Twice in a row must still start one session: pi does not lock session files.
  await group.getByRole('button', { name: /导出用的什么编码/ }).dblclick()
  await expect(conversation().getByText('导出用的什么编码？')).toBeVisible({ timeout: 40_000 })
  await expect(conversation().getByRole('button', { name: 'Read a file' })).toBeVisible()
  await expect(conversation().getByText('没有 BOM。')).toBeVisible()
  await expect(group.getByRole('listitem')).toHaveCount(1)

  // Another model, chosen for this session only.
  await page.getByRole('button', { name: /Mock Model · mock/ }).click()
  const menu = page.getByRole('group', { name: 'Model and thinking' })
  await expect(menu.getByRole('button', { name: /Mock Mini 64k/ })).toBeVisible()
  await menu.getByRole('button', { name: 'high', exact: true }).click()
  await expect(menu).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Mock Model · mock ?High/ })).toBeVisible()
  await page.getByRole('button', { name: /Mock Model · mock/ }).click()
  await shot('8-models')
  await menu.getByRole('button', { name: /Mock Mini/ }).click()
  await expect(page.getByRole('button', { name: /Mock Mini · mock/ })).toBeVisible()
  const earlier = box.model.requests.length
  await say('那就改成带 BOM 的。')
  await expect(conversation().getByText('Done.')).toBeVisible()
  expect(box.model.requests.length).toBe(earlier + 1)
  expect(box.model.models.at(-1)).toBe('mock-mini')
  expect(readFileSync(join(box.agent, 'settings.json'), 'utf8')).toBe(SETTINGS)
})

test('goes straight to a saved session, with nothing else shown on the way', async () => {
  await openProject()
  box.model.queue({ text: '用的是 `utf-8`。' })
  await say('导出用的什么编码？')
  await expect(conversation().getByText('用的是')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await app.close()

  await launch()
  await newSessionButton().click()
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible({ timeout: 40_000 })
  // The list of saved sessions may still be on its way.
  const saved = sessions().getByRole('button', { name: /导出用的什么编码/ })
  await expect(saved).toBeVisible({ timeout: 40_000 })

  // Notes what is on screen after every change, however briefly it stays.
  await page.evaluate(() => {
    const seen: string[] = []
    const note = () => {
      const now = JSON.stringify({
        rows: [...document.querySelectorAll('nav li > button:first-child')].map((row) => row.getAttribute('title')),
        title: document.querySelector('header span[title]')?.textContent ?? '',
        start: /Open a project folder|Starting pi/.test(document.querySelector('main')?.textContent ?? ''),
      })
      if (seen.at(-1) !== now) seen.push(now)
    }
    note()
    new MutationObserver(note).observe(document.body, { childList: true, subtree: true, characterData: true })
    Object.assign(window, { seen })
  })
  await saved.click()
  await expect(conversation().getByText('用的是')).toBeVisible({ timeout: 40_000 })

  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
  expect(seen.map((each) => JSON.parse(each) as unknown)).toEqual([
    { rows: ['New session', '导出用的什么编码？'], title: '笔记工具 notes', start: false },
    // The empty session that was left goes, and the saved one stays the one row it was.
    { rows: ['导出用的什么编码？'], title: '导出用的什么编码？', start: false },
  ])
})

test('folds folders away, and starts a session in one from its row', async () => {
  const budget = join(box.root, '预算表 budget')
  mkdirSync(budget)
  await openProject()
  box.model.queue({ text: '第一个回答。' }, { text: '第二个回答。' })
  await say('第一个问题')
  await expect(conversation().getByText('第一个回答。')).toBeVisible()
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, budget)
  await page.getByRole('button', { name: 'Open folder' }).click()
  await expect(page.getByText('What should pi do in 预算表 budget?')).toBeVisible({ timeout: 40_000 })
  await say('第二个问题')
  await expect(conversation().getByText('第二个回答。')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await app.close()
  // As for folders pi was only used in from a terminal: Pincers itself has not opened them.
  rmSync(join(box.root, 'user-data', 'pincers.json'))

  await launch()
  const region = (name: string) => sessions().getByRole('region', { name })
  const folder = (name: string) => region(name).getByRole('button', { name, exact: true })
  const rows = (name: string) => region(name).getByRole('listitem')
  const plus = (name: string) => region(name).getByRole('button', { name: `New session in ${name}` })
  const [notes, money] = ['笔记工具 notes', '预算表 budget']
  await expect(rows(notes)).toHaveCount(1)

  await folder(notes).click()
  await expect(folder(notes)).toHaveAttribute('aria-expanded', 'false')
  await expect(rows(notes)).toHaveCount(0)
  await expect(rows(money)).toHaveCount(1)
  // A search looks into folded folders too.
  await page.getByRole('searchbox', { name: 'Search sessions' }).fill('第一个')
  await expect(rows(notes)).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Search sessions' }).fill('')
  await expect(rows(notes)).toHaveCount(0)

  // The session on screen stays in view when its folder is folded.
  await region(money).getByRole('button', { name: /第二个问题/ }).click()
  await expect(conversation().getByText('第二个回答。')).toBeVisible({ timeout: 40_000 })
  await folder(money).click()
  await expect(rows(money)).toHaveText([/第二个问题/])

  await plus(notes).click()
  await expect(page.getByText(`What should pi do in ${notes}?`)).toBeVisible({ timeout: 40_000 })
  await expect(rows(notes)).toHaveText(['New session'])
  await expect(rows(money)).toHaveCount(0)
  await expect(folder(notes)).toHaveAttribute('aria-expanded', 'false')
  // An untouched one is already new: the plus goes to its box instead of starting another.
  await plus(notes).click()
  await expect(message()).toBeFocused()
  await expect(rows(notes)).toHaveCount(1)
  await folder(money).hover()
  await shot('14-folders')

  await app.close()
  await launch()
  await expect(folder(notes)).toHaveAttribute('aria-expanded', 'false')
  await expect(folder(money)).toHaveAttribute('aria-expanded', 'false')
  await folder(money).click()
  await expect(rows(money)).toHaveCount(1)
})

test('asks where exports go the first time, and again when that folder is gone', async () => {
  const chosen = join(box.root, '导出 exports')
  const other = join(box.root, '另一个 exports')
  mkdirSync(chosen)
  mkdirSync(other)
  const redirect = () =>
    app.evaluate(({ shell }) => {
      const shown: string[] = []
      const folders: string[] = []
      Object.assign(globalThis, { shown, folders })
      shell.showItemInFolder = (path) => void shown.push(path)
      shell.openPath = async (path) => (folders.push(path), '')
    })
  // Answers the folder dialog with this, or with Cancel, and keeps the titles it was asked with.
  const pick = (dir: string | null) =>
    app.evaluate(({ dialog }, dir) => {
      const titles: string[] = []
      Object.assign(globalThis, { titles })
      dialog.showOpenDialog = async (...args: unknown[]) => {
        titles.push((args.at(-1) as { title: string }).title)
        return { canceled: dir === null, filePaths: dir === null ? [] : [dir] }
      }
    }, dir)
  const kept = (name: 'titles' | 'shown' | 'folders') =>
    app.evaluate((_, name) => (globalThis as unknown as Record<string, string[]>)[name], name)
  const exportRow = async () => {
    await sessions().getByRole('button', { name: 'Session options' }).click()
    await page.getByRole('menuitem', { name: 'Export' }).click()
  }
  const notice = () => page.getByRole('status').filter({ hasText: 'Exported to' }).last()
  const dismiss = () => page.getByRole('button', { name: 'Dismiss notice' }).click()
  const settings = () => page.getByRole('region', { name: 'Settings' })
  const openButton = () => settings().getByRole('button', { name: 'Open', exact: true })

  await redirect()
  await openProject()
  box.model.queue(
    { thinking: '先看一眼。', tools: [{ name: 'bash', args: { command: 'echo hidden' } }] },
    { text: '测试里只读了导出代码。' },
  )
  await say('只读测试B')
  await expect(conversation().getByText('测试里只读了导出代码。')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)

  // There is no folder to begin with.
  await page.keyboard.press('Control+,')
  await expect(settings().getByText('Not set')).toBeVisible()
  await expect(openButton()).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Giving up exports nothing and says nothing.
  await pick(null)
  await sessions().getByRole('button', { name: 'Session options' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['Export', 'Delete'])
  await shot('15-row-menu')
  await page.getByRole('menuitem', { name: 'Export' }).click()
  await expect.poll(() => kept('titles')).toEqual(['Choose where exports go'])
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(notice()).toHaveCount(0)

  await pick(chosen)
  await exportRow()
  const today = new Date()
  const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
  const exported = join(chosen, `${date}-只读测试B.md`)
  await expect(notice()).toContainText(exported)
  expect(readFileSync(exported, 'utf8')).toBe('# 只读测试B\n\n## User\n\n只读测试B\n\n## Assistant\n\n测试里只读了导出代码。\n')
  await shot('16-exported')
  await notice().getByRole('button', { name: 'Open folder' }).click()
  await expect.poll(() => kept('shown')).toEqual([exported])
  await dismiss()

  // The next one goes there without asking.
  await pick(null)
  await exportRow()
  await expect(notice()).toContainText(join(chosen, `${date}-只读测试B (2).md`))
  expect(await kept('titles')).toEqual([])
  await dismiss()

  await page.keyboard.press('Control+,')
  await expect(settings().getByText(chosen)).toBeVisible()
  await openButton().click()
  await expect.poll(() => kept('folders')).toEqual([chosen])
  await shot('17-settings')
  // Nothing is written into pi's own folder, so it cannot be chosen.
  await pick(join(box.agent, 'prompts'))
  await settings().getByRole('button', { name: 'Choose folder' }).click()
  await expect(page.getByRole('alert')).toContainText('Pincers does not write into pi’s own folder.')
  await expect(settings().getByText(chosen)).toBeVisible()
  await dismiss()

  // A folder that is gone is not made again: Open says so, and Export asks.
  rmSync(chosen, { recursive: true })
  await openButton().click()
  await expect(page.getByRole('alert')).toContainText('Folder not found')
  await dismiss()
  await page.keyboard.press('Escape')
  await expect(settings()).toHaveCount(0)
  await expect(message()).toBeFocused()
  await pick(other)
  await exportRow()
  await expect(notice()).toContainText(join(other, `${date}-只读测试B.md`))
  expect(await kept('titles')).toEqual(['Choose where exports go'])
  expect(existsSync(chosen)).toBe(false)

  // The choice stays, and the gear opens the same page.
  await app.close()
  await launch()
  await redirect()
  await sessions().getByRole('button', { name: 'Settings' }).click()
  await expect(settings().getByText(other)).toBeVisible()
  // Going to a session leaves the page.
  await sessions().getByRole('button', { name: /只读测试B/ }).first().click()
  await expect(settings()).toHaveCount(0)
  await expect(conversation().getByText('测试里只读了导出代码。')).toBeVisible({ timeout: 40_000 })
})

test('draws the window, the text and the column as set, and names sessions with the chosen model', async () => {
  const zoom = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
  const columnWidth = async () => (await page.locator('footer > div').boundingBox())!.width
  const boxHeight = async () => (await message().boundingBox())!.height
  const settings = () => page.getByRole('region', { name: 'Settings' })
  const setting = (name: string) => settings().getByRole('combobox', { name })
  // From the main process: keys that Playwright types reach the page without passing Electron's handler.
  const ctrl = (key: string) =>
    app.evaluate(({ BrowserWindow }, keyCode) => {
      BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['control'] })
    }, key)
  await openProject()
  const height = await boxHeight()

  await page.keyboard.press('Control+,')
  await setting('Title model').selectOption({ label: 'Mock Mini' })
  await setting('Conversation width').selectOption('narrow')
  await setting('Text size').selectOption('18')
  await shot('21-appearance')
  await page.keyboard.press('Escape')
  // The column is as wide as chosen whatever the text size, and what is in it is larger.
  await expect.poll(columnWidth).toBeCloseTo(640, 0)
  expect((await boxHeight()) / height).toBeCloseTo(1.2, 1)
  // The box still grows to hold what is typed into it.
  await message().fill('一\n二\n三\n四')
  expect(await message().evaluate((box) => box.scrollHeight <= box.clientHeight + 1)).toBe(true)
  await message().fill('')

  box.model.titles.push({ text: '换行符的问题' })
  box.model.queue({ text: '好的。' })
  await say('看看导出的换行。')
  await expect(conversation().getByText('好的。')).toBeVisible()
  await expect.poll(() => box.model.titleRequests.map((request) => request.model)).toEqual(['mock-mini'])
  expect(box.model.models).toEqual(['mock-model'])

  // The keys step the same scale the page shows.
  await ctrl('=')
  await expect.poll(zoom).toBeCloseTo(1.1)
  await page.keyboard.press('Control+,')
  await expect(setting('Interface scale')).toHaveValue('1.1')
  await setting('Interface scale').selectOption('1.5')
  await expect.poll(zoom).toBeCloseTo(1.5)
  // 960 of the window's pixels are 640 of the page's.
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(640)
  // The strip the system draws its buttons in grew with the title bar, which still keeps clear of them.
  const area = await page.evaluate(() => {
    const overlay = (navigator as unknown as { windowControlsOverlay: { getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay
    return overlay.getTitlebarAreaRect().toJSON() as DOMRect
  })
  expect(area.height).toBeCloseTo(36, 0)
  await page.keyboard.press('Escape')
  // Nothing is pushed out of the window: the message box is still whole inside it.
  await expect(message()).toBeInViewport({ ratio: 1 })
  const button = (await page.locator('header button').last().boundingBox())!
  expect(button.x + button.width).toBeLessThanOrEqual(area.width)
  await shotZoomed('22-large')
  await ctrl('0')
  await expect.poll(zoom).toBeCloseTo(1)
  await ctrl('-')
  await expect.poll(zoom).toBeCloseTo(0.9)

  // All of it is there at the next start.
  await app.close()
  await launch()
  await expect.poll(zoom).toBeCloseTo(0.9)
  await sessions().getByRole('button', { name: 'Settings' }).click()
  await expect(setting('Interface scale')).toHaveValue('0.9')
  await expect(setting('Text size')).toHaveValue('18')
  await expect(setting('Conversation width')).toHaveValue('narrow')
  await expect(setting('Title model').locator('option:checked')).toHaveText('Mock Mini')
})

test('asks before trusting a folder that brings its own pi files', async () => {
  mkdirSync(join(box.project, '.pi'))
  writeFileSync(join(box.project, '.pi', 'settings.json'), '{}')
  const answer = (response: number) =>
    app.evaluate(({ dialog }, choice) => {
      dialog.showMessageBox = async (...args: unknown[]) => {
        Object.assign(globalThis, { asked: (args.at(-1) as { detail: string }).detail })
        return { response: choice, checkboxChecked: false }
      }
    }, response)

  await answer(2)
  await page.getByRole('button', { name: 'Open a project folder' }).click()
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { asked?: string }).asked)).toContain(box.project)
  await expect(page.getByRole('button', { name: 'Open a project folder' })).toBeEnabled()

  await answer(1)
  await openProject()
  await expect(message()).toBeVisible()
})

test('shows what changed and runs a terminal in the project folder', async () => {
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', ...args], { cwd: box.project, env: box.env })
  git('init', '--quiet')
  git('add', '--all')
  git('commit', '--quiet', '--message', 'Start')
  await openProject()

  await page.keyboard.press('Control+Shift+KeyD')
  const changes = page.getByRole('region', { name: 'Changes' })
  await expect(changes).toContainText('No changes since the last commit.')
  box.model.queue(
    {
      tools: [
        { name: 'edit', args: { path: 'src/export.py', edits: [{ oldText: 'encoding="utf-8"', newText: 'encoding="utf-8-sig", newline=""' }] } },
        { name: 'write', args: { path: 'docs/说明.md', content: '# 说明\n\n导出的 CSV 带 BOM。\n' } },
      ],
    },
    { text: '改好了。' },
  )
  await say('把导出编码改成带 BOM 的，再写一段说明。')
  await expect(changes).toContainText('说明.md')
  await expect(changes).toContainText('with open(out, "w", encoding="utf-8-sig", newline="") as f:')

  await page.keyboard.press('Control+Backquote')
  const terminal = page.getByRole('region', { name: 'Terminal' })
  const screen = terminal.locator('.xterm-rows')
  // Both shells show the folder's name in their prompt.
  await expect(screen).toContainText('notes', { timeout: 30_000 })
  await expect(screen).toHaveCSS('font-family', /^Consolas, "Microsoft YaHei UI"/)
  await shot('9-changes-and-terminal')
  // The pi on the terminal's PATH is the one that comes with the app.
  await page.keyboard.type('pi --version')
  await page.keyboard.press('Enter')
  await expect(screen).toContainText('1.12.0', { timeout: 40_000 })

  // A commit typed into the terminal shows up in the changes by itself.
  await page.keyboard.type('git add --all; git -c user.name=Sample -c user.email=sample@example.com commit --quiet --message Export')
  await page.keyboard.press('Enter')
  await expect(changes).toContainText('No changes since the last commit.', { timeout: 30_000 })

  // Putting the panel away keeps the shell and what it printed.
  await page.getByRole('button', { name: 'Close terminal' }).click()
  await expect(terminal).toHaveCount(0)
  await page.getByRole('button', { name: 'Terminal', exact: true }).click()
  await expect(screen).toContainText('1.12.0')
  await page.getByRole('button', { name: 'Close changes' }).click()
  await expect(changes).toHaveCount(0)
})

test('deletes saved sessions for good, the one on screen too', async () => {
  const files = () => readdirSync(join(box.agent, 'sessions'), { recursive: true }).filter((name) => String(name).endsWith('.jsonl'))
  await openProject()
  box.model.queue({ text: '第一个回答。' }, { text: '第二个回答。' })
  await say('第一个问题')
  await expect(conversation().getByText('第一个回答。')).toBeVisible()
  await newSessionButton().click()
  // Until pi has started for it, the box on screen is still the first session's.
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible({ timeout: 40_000 })
  await say('第二个问题')
  await expect(conversation().getByText('第二个回答。')).toBeVisible()
  const group = sessions().getByRole('region', { name: '笔记工具 notes' })
  const rows = group.getByRole('listitem')
  await expect(rows).toHaveCount(2)
  expect(files()).toHaveLength(2)

  // One that is not on screen, by the right mouse button.
  await rows.filter({ hasText: '第一个问题' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete session?' })
  await expect(dialog).toContainText('“第一个问题” will be permanently deleted.')
  await shot('11-delete')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(files()).toHaveLength(2)

  await rows.filter({ hasText: '第一个问题' }).hover()
  await rows.filter({ hasText: '第一个问题' }).getByRole('button', { name: 'Session options' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(rows).toHaveCount(1)
  await expect.poll(files).toHaveLength(1)
  await expect(conversation().getByText('第二个回答。')).toBeVisible()

  // The one on screen: an empty session takes its place.
  await rows.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible({ timeout: 40_000 })
  await expect.poll(files).toHaveLength(0)

  await app.close()
  await launch()
  await expect(page.getByRole('button', { name: 'Open a project folder' })).toBeVisible()
  await expect(sessions().getByRole('listitem')).toHaveCount(0)
})

test('shows under a message when it was said, and copies it or what is selected', async () => {
  await openProject()
  box.model.queue({ tools: [{ name: 'read', args: { path: 'src/export.py' } }] }, { text: '导出用的是 `utf-8`，改成 `utf-8-sig` 就好。' })
  await say('看看导出代码')

  const own = conversation().locator('[data-turn=own]')
  const reply = conversation().locator('[data-turn=reply]')
  const footer = (turn: typeof own) => turn.locator('[data-footer]')
  const left = async (target: typeof own) => (await target.boundingBox())!.x
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())
  // The reply gets its footer when the run is over.
  await expect(footer(reply)).toHaveCount(1)

  // Nothing shows until the pointer is on the message's row, which is as wide as the conversation.
  await expect(footer(own)).toHaveCSS('opacity', '0')
  const before = await reply.boundingBox()
  await own.hover({ position: { x: 5, y: 5 } })
  await expect(footer(own)).toHaveCSS('opacity', '1')
  await expect(footer(reply)).toHaveCSS('opacity', '0')
  expect(await reply.boundingBox()).toEqual(before)

  // Mine: time, copy, rewind. The time says in full when it is pointed at.
  const time = footer(own).locator('time')
  await expect(time).toHaveText('just now')
  expect(await left(time)).toBeLessThan(await left(own.getByRole('button', { name: 'Copy message' })))
  expect(await left(own.getByRole('button', { name: 'Copy message' }))).toBeLessThan(await left(own.getByRole('button', { name: 'Rewind to here' })))
  await time.hover()
  const full = own.getByRole('tooltip').filter({ hasText: String(new Date().getFullYear()) })
  await expect(full).toHaveCSS('opacity', '1')
  await shot('12-footer-time')
  await own.getByRole('button', { name: 'Rewind to here' }).hover()
  await expect(own.getByRole('tooltip').filter({ hasText: 'Not available yet.' })).toHaveCSS('opacity', '1')
  await shot('13-footer-rewind')
  await own.getByRole('button', { name: 'Copy message' }).click()
  await expect.poll(clipboard).toBe('看看导出代码')

  // A reply's: copy, then time. Copy takes what pi wrote, not what it did.
  await reply.hover({ position: { x: 5, y: 5 } })
  await expect(footer(reply)).toHaveCSS('opacity', '1')
  expect(await left(reply.getByRole('button', { name: 'Copy message' }))).toBeLessThan(await left(footer(reply).locator('time')))
  await reply.getByRole('button', { name: 'Copy message' }).click()
  await expect.poll(clipboard).toBe('导出用的是 `utf-8`，改成 `utf-8-sig` 就好。')

  // The whole line of a group opens it, far from its words too.
  const group = reply.locator('button[aria-expanded]').first()
  const line = (await group.boundingBox())!
  expect(line.width).toBeGreaterThan((await reply.boundingBox())!.width - 10)
  await group.click({ position: { x: line.width - 5, y: line.height / 2 } })
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await reply.getByRole('button', { name: /export\.py/ }).click()
  await expect(reply.getByText('def export_notes')).toBeVisible()

  // The lines that open and shut cannot be selected; what they open can be.
  const selected = await page.evaluate(() => {
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('main')!)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(range)
    return getSelection()!.toString()
  })
  expect(selected).toContain('就好')
  expect(selected).toContain('def export_notes')
  expect(selected).not.toContain('Read a file')
  await page.evaluate(() => getSelection()!.removeAllRanges())

  // Dragging over what is open selects it, even when the pointer strays onto a title line, and opens or
  // shuts nothing. Ctrl+C copies it.
  const title = reply.getByRole('button', { name: /export\.py/ })
  const content = (await reply.locator('pre', { hasText: 'def export_notes' }).boundingBox())!
  const above = (await title.boundingBox())!
  await page.mouse.move(content.x + 2, content.y + 6)
  await page.mouse.down()
  await page.mouse.move(above.x + 60, above.y + above.height / 2, { steps: 4 })
  await page.mouse.move(content.x + content.width - 4, content.y + content.height - 6, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.press('Control+c')
  await expect.poll(clipboard).toContain('def export_notes')
  await page.mouse.move(content.x + 120, content.y + 30)
  await page.mouse.down()
  await page.mouse.move(above.x + 60, above.y + above.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(title).toHaveAttribute('aria-expanded', 'true')
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await shot('18-selected')

  // A right click: the system's menu, stubbed here because nothing can reach it once it is open.
  await app.evaluate(({ Menu }) => {
    const shown: string[][] = []
    Object.assign(globalThis, { shown })
    const build = Menu.buildFromTemplate.bind(Menu)
    Menu.buildFromTemplate = (template) => {
      shown.push(template.map((item) => String(item.role ?? item.type)))
      const menu = build(template)
      menu.popup = () => {}
      return menu
    }
  })
  const shown = () => app.evaluate(() => (globalThis as unknown as { shown: string[][] }).shown)
  const words = reply.locator('p')
  await words.selectText()
  await words.click({ button: 'right' })
  await expect.poll(shown).toEqual([['copy']])
  await message().click({ button: 'right' })
  await expect.poll(shown).toEqual([['copy'], ['cut', 'copy', 'paste', 'separator', 'selectAll']])
})

test('reminds the person when a session they are not looking at wants them, and goes there on a click', async () => {
  await openProject()
  // The window says whether it is in front, the system's notifications are kept instead of shown, and the
  // clock can be moved on in place of waiting out the minute.
  await app.evaluate(({ BrowserWindow, Notification }) => {
    const seen = { toasts: [] as Electron.Notification[], flashes: [] as boolean[], focused: true, skew: 0 }
    Object.assign(globalThis, { seen })
    const window = BrowserWindow.getAllWindows()[0]!
    window.isFocused = () => seen.focused
    window.flashFrame = (on) => void seen.flashes.push(on)
    Notification.isSupported = () => true
    Notification.prototype.show = function (this: Electron.Notification) {
      seen.toasts.push(this)
    }
    const now = Date.now
    Date.now = () => now() + seen.skew
  })
  type Seen = { toasts: Electron.Notification[]; flashes: boolean[]; focused: boolean; skew: number }
  const change = (values: Partial<Seen>) =>
    app.evaluate((_electron, to) => void Object.assign((globalThis as unknown as { seen: Seen }).seen, to), values)
  const toasts = () =>
    app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.toasts.map(({ title, body }) => `${title}: ${body}`))
  const flashes = () => app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.flashes)
  const running = page.getByRole('button', { name: 'Stop', exact: true })
  /** A run that is still going when this returns, and counts as long when it ends. */
  const longRun = async (text: string, chunks: number) => {
    await change({ skew: 0 })
    box.model.queue({ text: `${text} ${'word '.repeat(chunks * 2)}`, delayMs: 300 })
    await say(text)
    await expect(running).toBeVisible()
    await change({ skew: 65_000 })
  }

  // Watched to its end: nothing to say.
  await longRun('看着它跑完', 3)
  await expect(running).toHaveCount(0)
  expect(await toasts()).toEqual([])

  // Another session on screen when it ends.
  await longRun('换去别的会话', 25)
  await newSessionButton().click()
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible({ timeout: 40_000 })
  await expect.poll(toasts, { timeout: 30_000 }).toEqual([expect.stringMatching(/^笔记工具 notes: Done after 1m \d+s$/)])
  expect(await flashes()).toEqual([])
  await app.evaluate(() => void (globalThis as unknown as { seen: Seen }).seen.toasts[0]!.emit('click'))
  await expect(conversation().getByText('换去别的会话', { exact: true })).toBeVisible()

  // Behind another program's window: the taskbar button flashes until the window is back.
  await change({ focused: false })
  await longRun('窗口不在前面', 3)
  await expect.poll(toasts).toHaveLength(2)
  expect(await flashes()).toEqual([true])
  await app.evaluate(({ BrowserWindow }) => void BrowserWindow.getAllWindows()[0]!.emit('focus'))
  expect(await flashes()).toEqual([true, false])

  // A reminder clicked after Pincers was closed and opened again finds the session by its file.
  const sessionFiles = readdirSync(join(box.agent, 'sessions'), { recursive: true, encoding: 'utf8' })
  const [file] = sessionFiles.filter((name) => name.endsWith('.jsonl')).map((name) => join(box.agent, 'sessions', name))
  await app.close()
  await launch()
  await expect(page.getByRole('button', { name: 'Open a project folder' })).toBeVisible()
  await app.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0]!.webContents.send('pincers:show', { session: null, file: path })
  }, file!)
  await expect(conversation().getByText('看着它跑完', { exact: true })).toBeVisible({ timeout: 40_000 })
})

test('has Windows take the toast as it is written', async () => {
  test.skip(process.platform !== 'win32', 'Toasts are Windows’')
  await openProject()
  await app.evaluate(({ BrowserWindow, Notification }) => {
    const outcomes: string[] = []
    Object.assign(globalThis, { outcomes })
    BrowserWindow.getAllWindows()[0]!.isFocused = () => false
    const show = Notification.prototype.show
    Notification.prototype.show = function (this: Electron.Notification) {
      this.on('show', () => outcomes.push('show'))
      this.on('failed', (_event, error) => outcomes.push(`failed: ${error}`))
      show.call(this)
    }
    const now = Date.now
    let skew = 0
    Date.now = () => now() + skew
    Object.assign(globalThis, { later: () => (skew = 65_000) })
  })
  // A name that would break the XML if it were not escaped.
  await say('/rename 读 <a> & "b"')
  await expect(page.getByRole('banner')).toContainText('读 <a> & "b"')
  box.model.queue({ text: 'word '.repeat(20), delayMs: 300 })
  await say('跑久一点')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await app.evaluate(() => void (globalThis as unknown as { later(): void }).later())
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { outcomes: string[] }).outcomes), { timeout: 30_000 })
    .toEqual(['show'])
})

test('names a new session after its first message', async () => {
  await openProject()
  box.model.titles.push({ text: '《导出乱码排查》' })
  await say('导出的 CSV 用 Excel 打开全是乱码，帮我看看是哪里的问题。')
  await expect(page.getByText('Done.')).toBeVisible()
  await expect(page.getByRole('banner')).toContainText('导出乱码排查')
  await expect(sessions().getByRole('listitem').filter({ hasText: '导出乱码排查' })).toHaveCount(1)
  await shot('19-titled')
  // Still known by it after a restart, when the list is read from the files.
  await app.close()
  await launch()
  await expect(sessions().getByRole('listitem').filter({ hasText: '导出乱码排查' })).toHaveCount(1, { timeout: 40_000 })
})
