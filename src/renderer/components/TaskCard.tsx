/** A widget made of ☐ and ☑ lines, drawn as a task list. */
import type { ChecklistItem } from '../../shared/checklist.ts'

function Done() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" role="img" aria-label="Done" className="shrink-0">
      <circle cx="8" cy="8" r="7" fill="#c3c2b7" />
      <path d="M4.8 8.3 7 10.4l4.2-4.5" fill="none" stroke="#151515" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Active() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" role="img" aria-label="In progress" className="shrink-0">
      <circle cx="8" cy="8" r="6.2" stroke="#4a4945" strokeWidth="1.6" />
      <path className="spinner" d="M8 1.8a6.2 6.2 0 0 1 6.2 6.2" stroke="#e9e8e4" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function Pending() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" role="img" aria-label="Pending" className="shrink-0">
      <circle cx="8" cy="8" r="6.2" stroke="#8e8c86" strokeWidth="1.4" strokeDasharray="2.6 2.27" />
    </svg>
  )
}

export function TaskCard({ items, running }: { items: ChecklistItem[]; running: boolean }) {
  // The list only says done or not; while pi works, the first open item is the one in progress.
  const current = running ? items.findIndex((item) => !item.done) : -1
  return (
    <ul aria-label="Tasks" className="mt-2.5 rounded-xl border border-line px-5 py-3">
      {items.map((item, at) => (
        <li key={at} className={`flex h-[33px] items-center gap-3 ${item.done ? 'text-soft' : 'text-fg'}`}>
          {item.done ? <Done /> : at === current ? <Active /> : <Pending />}
          <span className="truncate" title={item.text}>
            {item.text}
          </span>
        </li>
      ))}
    </ul>
  )
}
