import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { parseChecklist } from '../../shared/checklist.ts'
import { buildTurns, liveGroups, type ReplySegment } from '../../shared/segments.ts'
import { folderName } from '../../shared/format.ts'
import type { View } from '../../shared/view.ts'
import { reportError, useSession } from '../store.ts'
import { useColumn } from '../useColumn.ts'
import { DialogCard } from './DialogCard.tsx'
import { ArrowDownIcon } from './icons.tsx'
import { Indicator } from './Indicator.tsx'
import { Markdown } from './Markdown.tsx'
import { MessageFooter } from './MessageFooter.tsx'
import { TaskCard } from './TaskCard.tsx'
import { ToolGroup } from './ToolGroup.tsx'
import { UserMessage } from './UserMessage.tsx'

/** Keeps the end in view while content grows, unless the person has scrolled up to read. */
function useStickToBottom(sent: number) {
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastTop = useRef(0)
  const [atBottom, setAtBottom] = useState(true)

  const toBottom = () => {
    stick.current = true
    const element = scroller.current!
    element.scrollTop = element.scrollHeight
  }

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const element = scroller.current!
      if (stick.current) element.scrollTop = element.scrollHeight
      else setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight < 40)
    })
    observer.observe(content.current!)
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])

  // A message the person just sent is always brought into view.
  useLayoutEffect(toBottom, [sent])

  const onScroll = () => {
    const element = scroller.current!
    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < 40
    if (bottom) stick.current = true
    // Only scrolling up lets go; content growing between two scroll events must not.
    else if (element.scrollTop < lastTop.current) stick.current = false
    lastTop.current = element.scrollTop
    setAtBottom(bottom || stick.current)
  }

  return { scroller, content, atBottom, onScroll, toBottom }
}

function ExitCard({ code, stderr }: { code: number | null; stderr: string }) {
  const session = useSession()
  return (
    <div className="mt-3 rounded-xl border border-[#5a2c2e] bg-[#1f1718] px-4 py-3.5" role="alert">
      <div className="font-semibold text-bright">
        pi stopped unexpectedly{code === null ? '' : ` (exit code ${code})`}.
      </div>
      {stderr.trim() && (
        <pre className="code mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{stderr.trim()}</pre>
      )}
      <button
        onClick={() => void window.pincers.restart(session).catch(reportError)}
        className="mt-3 h-[34px] rounded-[9px] bg-fg px-3.5 text-[14px] font-semibold text-bg"
      >
        Restart
      </button>
    </div>
  )
}

export function Conversation({ view }: { view: View }) {
  const turns = useMemo(() => buildTurns(view.items), [view.items])
  const sent = view.items.filter((item) => item.kind === 'user').length
  const { scroller, content, atBottom, onScroll, toBottom } = useStickToBottom(sent)
  const column = useColumn(10)

  const checklists = Object.entries(view.widgets).flatMap(([key, widget]) => {
    const items = parseChecklist(widget.lines)
    return items && items.length > 0 ? [{ key, items }] : []
  })
  // RPC does not say which call a dialog is about; calls wait in order, so take the first unfinished one.
  const waitingId =
    view.dialogs.length > 0
      ? (Object.values(view.tools).find((tool) => tool.status === 'running' || tool.status === 'pending')?.id ?? null)
      : null
  const going = view.running && !view.stopping
  const live = liveGroups(turns, view.tools, going)
  // One timer for the whole run. It is on the group at work, and at the end of the conversation when none is.
  const since = going ? view.runStartedAt : null
  const timed = since === null ? undefined : live.at(-1)

  const render = (segment: ReplySegment) => {
    switch (segment.type) {
      case 'text':
        return (
          <div key={segment.key} className="mx-1 mb-2.5">
            <Markdown text={segment.text} live={segment.live} />
          </div>
        )
      case 'group':
        return (
          <ToolGroup
            key={segment.key}
            id={segment.key}
            entries={segment.entries}
            tools={view.tools}
            projectDir={view.projectDir}
            waitingId={waitingId}
            live={live.includes(segment.key)}
            asking={view.dialogs.length > 0}
            since={segment.key === timed ? since : null}
          />
        )
      case 'custom':
        return (
          <div key={segment.key} className="mb-2.5 rounded-xl border border-line px-4 py-3">
            <div className="mb-1 text-[13px] text-faint">{segment.label}</div>
            <Markdown text={segment.text} />
          </div>
        )
      case 'notice':
        return (
          <div key={segment.key} className="mb-2.5 text-center text-[13px] text-faint">
            {segment.text}
          </div>
        )
      case 'error':
        return (
          <div key={segment.key} role="alert" className="mb-2.5 rounded-xl border border-[#5a2c2e] bg-[#1f1718] px-4 py-2.5 text-[14px] text-remove [overflow-wrap:anywhere]">
            {segment.text}
          </div>
        )
    }
  }

  const blank = turns.every((turn) => turn.type === 'reply' && turn.segments.length === 0)
  const empty = blank && !view.running && view.dialogs.length === 0 && !view.exit && !view.loading

  return (
    <main className="relative min-h-0 flex-1">
      <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto [scrollbar-gutter:stable_both-edges]">
        {/* The 10 px are the padding, so that what is read is as wide as the message box. */}
        <div ref={content} className="mx-auto flex flex-col px-[5px] pt-[14px] pb-4" style={column}>
          {empty && view.projectDir && (
            <p className="pt-[18vh] text-center text-faint">What should pi do in {folderName(view.projectDir)}?</p>
          )}
          {view.loading && blank && <p className="pt-[18vh] text-center text-faint">Loading session…</p>}
          {turns.map((turn, index) =>
            turn.type === 'user' ? (
              <UserMessage key={turn.key} text={turn.text} images={turn.images} at={turn.at} />
            ) : (
              <div key={turn.key} data-turn="reply" className="group/turn flex flex-col">
                {turn.segments.map(render)}
                {/* The last reply is not over while pi runs. */}
                {turn.answered && turn.segments.length > 0 && !(view.running && index === turns.length - 1) && (
                  <MessageFooter own={false} at={turn.at} text={turn.text} />
                )}
              </div>
            ),
          )}
          {checklists.map(({ key, items }) => (
            <TaskCard key={key} items={items} running={view.running} />
          ))}
          <Indicator view={view} since={timed === undefined ? since : null} />
          {view.dialogs[0] && <DialogCard key={view.dialogs[0].id} dialog={view.dialogs[0]} count={view.dialogs.length} />}
          {view.exit && <ExitCard code={view.exit.code} stderr={view.exit.stderr} />}
        </div>
      </div>
      {!atBottom && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-bg to-transparent" />
      )}
      {!atBottom && (
        <button
          aria-label="Scroll to bottom"
          title="Scroll to bottom"
          onClick={toBottom}
          className="absolute bottom-4 left-1/2 flex size-[42px] -translate-x-1/2 items-center justify-center rounded-full border border-[#333331] bg-menu text-bright hover:bg-hover"
        >
          <ArrowDownIcon />
        </button>
      )}
    </main>
  )
}
