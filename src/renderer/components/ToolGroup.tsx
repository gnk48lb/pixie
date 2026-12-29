/** Consecutive tool calls and thinking, folded under one line that says what happened. */
import { formatElapsed } from '../../shared/format.ts'
import type { GroupEntry } from '../../shared/segments.ts'
import { diffCounts, groupSummary, parseDiff, runningLabel, stringArg, toolKind, toolTitle } from '../../shared/tools.ts'
import type { ToolState } from '../../shared/view.ts'
import { extensionOf } from '../highlight.ts'
import { dataUrl } from '../images.ts'
import { useKept, useSession } from '../store.ts'
import { useNow } from '../useNow.ts'
import { Highlighted } from './CodeBlock.tsx'
import { ChevronDown, ChevronRight } from './icons.tsx'
import { SpinningDots } from './Indicator.tsx'

interface Props {
  /** Identifies the group, so that it stays open once opened. */
  id: string
  entries: GroupEntry[]
  tools: Record<string, ToolState>
  projectDir: string | null
  /** The call an open dialog is most likely about. */
  waitingId: string | null
}

/** Whether something was opened. Only a click changes it, and it lasts while the app runs. */
function useOpened(id: string): [boolean, () => void] {
  const [open, setOpen] = useKept(`${useSession()}:open:${id}`, false)
  return [open, () => setOpen((current) => !current)]
}

export function ToolGroup({ id, entries, tools, projectDir, waitingId }: Props) {
  // Following the run instead would open and close it between every two calls.
  const [open, toggle] = useOpened(id)
  const calls = entries.flatMap((entry) => (entry.type === 'tool' && tools[entry.id] ? [tools[entry.id]!] : []))
  const active = calls.filter((call) => call.status === 'running' || call.status === 'pending')
  const thinking = entries.some((entry) => entry.type === 'thinking' && entry.live)
  const live = active.length > 0 || thinking
  const waiting = !open && calls.some((call) => call.id === waitingId)
  const started = Math.min(...active.flatMap((call) => (call.startedAt ? [call.startedAt] : [])))
  const now = useNow(live)

  const only = entries.length === 1 && entries[0]!.type === 'thinking' ? entries[0] : null
  const label = active.length > 0 ? runningLabel(active) : thinking ? 'Thinking…' : groupSummary(calls) || 'Thought'

  return (
    <div className="mb-2">
      <button
        className={`mx-1 my-0.5 flex items-center gap-2 py-0.5 ${live ? 'text-fg' : 'text-muted hover:text-fg'}`}
        aria-expanded={open}
        onClick={toggle}
      >
        {live && <SpinningDots />}
        <span>{label}</span>
        {Number.isFinite(started) && <span className="text-faint">{formatElapsed(now - started)}</span>}
        {open ? <ChevronDown /> : <ChevronRight />}
        {waiting && <span className="pl-2 text-[13px] text-warn">Waiting for your answer</span>}
      </button>
      {open && only && <ThinkingText text={only.text} />}
      {open && !only && (
        <div className="overflow-hidden rounded-xl border border-line">
          {entries.map((entry) =>
            entry.type === 'thinking' ? (
              <ThinkingRow key={entry.key} id={entry.key} text={entry.text} live={entry.live} />
            ) : (
              tools[entry.id] && (
                <ToolRow key={entry.id} tool={tools[entry.id]!} projectDir={projectDir} waiting={entry.id === waitingId} />
              )
            ),
          )}
        </div>
      )}
    </div>
  )
}

const row =
  'flex h-[36px] w-full items-center gap-[7px] overflow-hidden px-[9px] text-left text-[14px] whitespace-nowrap text-[#94928c] hover:text-fg'

function ThinkingText({ text }: { text: string }) {
  return <div className="mx-3 mb-2.5 text-[14px] whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{text}</div>
}

function ThinkingRow({ id, text, live }: { id: string; text: string; live: boolean }) {
  const [open, toggle] = useOpened(id)
  return (
    <div className="border-line not-first:border-t">
      <button className={row} aria-expanded={open} onClick={toggle}>
        <span className={live ? 'shimmer' : ''}>{live ? 'Thinking…' : 'Thought'}</span>
        {open ? <ChevronDown /> : <ChevronRight />}
      </button>
      {open && <ThinkingText text={text} />}
    </div>
  )
}

interface RowProps {
  tool: ToolState
  projectDir: string | null
  waiting: boolean
}

function ToolRow({ tool, projectDir, waiting }: RowProps) {
  const [open, toggle] = useOpened(tool.id)
  const title = toolTitle(tool.name, tool.args, projectDir)
  const counts = tool.diff ? diffCounts(tool.diff) : null
  const running = tool.status === 'running' && !waiting
  return (
    <div className="border-line not-first:border-t">
      <button className={row} aria-expanded={open} onClick={toggle}>
        <span className={`truncate ${title.mono ? 'font-mono text-[12.5px]' : ''} ${running ? 'shimmer' : ''}`}>
          {title.text}
        </span>
        {counts && counts.added > 0 && <span className="text-add">+{counts.added}</span>}
        {counts && counts.removed > 0 && <span className="text-remove">−{counts.removed}</span>}
        {open ? <ChevronDown /> : <ChevronRight />}
        {waiting && <span className="ml-auto pl-2 text-[13px] text-warn">Waiting for your answer</span>}
        {tool.status === 'error' && <span className="ml-auto pl-2 text-[13px] text-remove">Failed</span>}
        {tool.status === 'cancelled' && <span className="ml-auto pl-2 text-[13px] text-faint">Stopped</span>}
      </button>
      {open && <Details tool={tool} />}
    </div>
  )
}

function Output({ text, error }: { text: string; error: boolean }) {
  if (!text.trim()) return null
  return (
    <pre className={`code mx-2.5 mb-2.5 max-h-[260px] overflow-auto ${error ? 'text-remove' : 'text-soft'}`}>{text}</pre>
  )
}

function Source({ code, lang, prompt }: { code: string; lang: string | undefined; prompt?: string }) {
  return (
    <div className="code relative mx-2 mb-2 max-h-[260px] overflow-auto rounded-[10px] border border-[#2f2f2d] bg-sunken px-3 py-[5px]">
      {prompt && <span className="absolute left-3 text-faint select-none">{prompt}</span>}
      <pre className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${prompt ? 'pl-[18px]' : ''}`}>
        <Highlighted code={code} lang={lang} />
      </pre>
    </div>
  )
}

function Diff({ diff }: { diff: string }) {
  return (
    <div className="code mx-2 mb-2 max-h-[320px] overflow-auto rounded-[10px] border border-[#2f2f2d] py-1.5 leading-[18px]">
      <div className="w-max min-w-full">
        {parseDiff(diff).map((line, at) => (
          <div
            key={at}
            className={`flex gap-3 px-3 ${
              line.kind === 'add' ? 'bg-[#16301d] text-[#ade096]' : line.kind === 'remove' ? 'bg-[#35191b] text-[#f2aaa7]' : 'text-soft'
            }`}
          >
            <span className="w-8 shrink-0 text-right text-faint select-none">{line.number}</span>
            <span className="w-2 shrink-0 select-none">{line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ''}</span>
            <span className="whitespace-pre">{line.text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Details({ tool }: { tool: ToolState }) {
  const kind = toolKind(tool.name)
  const failed = tool.status === 'error'
  const output = <Output text={tool.output} error={failed} />
  const command = stringArg(tool.args, 'command')
  const path = stringArg(tool.args, 'path')
  const content = stringArg(tool.args, 'content')

  let body
  if (command !== null) {
    body = (
      <>
        <Source code={command} lang={tool.name === 'powershell' ? 'powershell' : 'bash'} prompt="$" />
        {output}
      </>
    )
  } else if (kind === 'edit' && tool.diff) {
    body = <Diff diff={tool.diff} />
  } else if (kind === 'write' && content !== null) {
    body = (
      <>
        <Source code={content} lang={path ? extensionOf(path) : undefined} />
        {failed && output}
      </>
    )
  } else if (kind === 'read') {
    body = output
  } else {
    const args = Object.keys(tool.args).length > 0 ? JSON.stringify(tool.args, null, 2) : ''
    body = (
      <>
        {args && <Source code={args} lang="json" />}
        {output}
      </>
    )
  }

  return (
    <>
      {body}
      {tool.images.map((image, at) => (
        <img key={at} src={dataUrl(image)} alt="Tool output" className="mx-2.5 mb-2.5 max-h-80 max-w-[calc(100%-20px)] rounded-lg" />
      ))}
    </>
  )
}
