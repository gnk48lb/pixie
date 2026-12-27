/**
 * The whole app: Electron, the built page, the bundled pi and the mock model. All content is made up;
 * the screenshots are published by CI.
 *
 * Set PIXIE_E2E_APP to the path of a packaged pixie executable to run the same tests against it.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { createSandbox, type Sandbox } from '../integration/sandbox.ts'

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

  const packaged = process.env.PIXIE_E2E_APP
  const flags = [`--user-data-dir=${join(box.root, 'user-data')}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]
  app = await _electron.launch({
    ...(packaged ? { executablePath: packaged, args: flags } : { args: [repo, ...flags] }),
    env: { ...(box.env as Record<string, string>), PIXIE_NODE: process.execPath },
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
  problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1128, 752))
  // Screenshots need a shown window.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())).toBe(true)
})

test.afterEach(async () => {
  await app.close()
  await box.dispose()
  expect(problems).toEqual([])
})

const message = () => page.getByRole('textbox', { name: 'Message' })
const shot = (name: string) => page.screenshot({ path: join(shots, `${name}.png`) })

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

  box.model.queue({ text: '好，先跑全部测试。', tools: [{ name: 'bash', args: { command: 'sleep 20', description: '跑全部测试' } }] })
  await say('再跑一遍全部测试。')
  await expect(page.getByRole('button', { name: /Running a command/ })).toBeVisible()
  await say('表头也改成中文')
  await expect(page.getByText('Queued · steer')).toBeVisible()
  await shot('5-running')

  await message().press('Escape')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await expect(message()).toHaveValue('表头也改成中文')
  await expect(page.getByText('Queued · steer')).toHaveCount(0)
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
  await expect(page.getByText('记住这句话。')).toBeVisible()
  await expect(page.getByText('记住了。')).toBeVisible()
  await say('还在吗？')
  await expect(page.getByText('Done.')).toBeVisible()
  // The restarted pi sends the earlier exchange to the model again.
  expect(JSON.stringify(box.model.requests.at(-1))).toContain('记住这句话。')
})

test('asks before cutting a run short', async () => {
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
  const running = page.getByRole('button', { name: /Running a command/ })
  const longRun = async () => {
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'sleep 20', description: '跑全部测试' } }] })
    await say('跑一遍全部测试。')
    await expect(running).toBeVisible()
  }

  await answer(1) // Keep working
  await longRun()
  await page.getByRole('button', { name: 'New session' }).click()
  await expect.poll(asked).toEqual(['Start a new session?'])
  await page.getByRole('button', { name: 'Open folder' }).click()
  await expect.poll(asked).toEqual(['Start a new session?', 'Switch folders?'])
  await closeWindow()
  await expect.poll(asked).toEqual(['Start a new session?', 'Switch folders?', 'Close pixie?'])
  await expect(running).toBeVisible()

  await answer(0) // Go ahead
  await page.getByRole('button', { name: 'New session' }).click()
  await expect(page.getByText('What should pi do in 笔记工具 notes?')).toBeVisible()
  await expect(running).toHaveCount(0)

  await longRun()
  const exited = app.waitForEvent('close')
  await closeWindow()
  await exited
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
