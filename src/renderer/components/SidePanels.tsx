/** The column of cards beside the conversation: the changes above the terminal when both are open. */
import { useDragSize } from '../useDragSize.ts'
import { ChangesPanel } from './ChangesPanel.tsx'
import { TerminalPanel } from './TerminalPanel.tsx'

interface Props {
  session: string
  dir: string
  /** Changes when files may have been written. */
  revision: string
  terminal: boolean
  onCloseTerminal: () => void
  changes: boolean
  onCloseChanges: () => void
}

export function SidePanels({ session, dir, revision, terminal, onCloseTerminal, changes, onCloseChanges }: Props) {
  const [width, widthHandle] = useDragSize('panel-width', Math.max(300, Math.round(innerWidth * 0.42)), 260, 'x')
  const [height, heightHandle] = useDragSize('terminal-height', Math.round(innerHeight * 0.45), 120, 'y')
  return (
    // The conversation keeps 360px of the space, however wide the column was dragged.
    <div className="relative flex max-w-[calc(100%-360px)] min-w-[240px] shrink-0 flex-col gap-1.5 pt-1 pr-2 pb-[9px] pl-1" style={{ width }}>
      <div aria-hidden="true" className="absolute inset-y-0 left-0 z-10 w-[5px] cursor-ew-resize" {...widthHandle} />
      {changes && <ChangesPanel key={`changes:${dir}`} session={session} revision={revision} onClose={onCloseChanges} />}
      {terminal && (
        <TerminalPanel key={`terminal:${dir}`} session={session} onClose={onCloseTerminal} stacked={changes ? { height, handle: heightHandle } : undefined} />
      )}
    </div>
  )
}
