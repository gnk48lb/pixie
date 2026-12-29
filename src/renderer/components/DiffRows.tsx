import type { DiffLine } from '../../shared/tools.ts'

const tint = {
  add: 'bg-[#16301d] text-[#ade096]',
  remove: 'bg-[#35191b] text-[#f2aaa7]',
  context: 'text-soft',
}
const mark = { add: '+', remove: '−', context: '' }

/** Numbered lines of a diff. Wrap them in a box that scrolls sideways. */
export function DiffRows({ lines }: { lines: DiffLine[] }) {
  return lines.map((line, at) => (
    <div key={at} className={`flex gap-3 px-3 ${tint[line.kind]}`}>
      <span className="w-8 shrink-0 text-right text-faint select-none">{line.number}</span>
      <span className="w-2 shrink-0 select-none">{mark[line.kind]}</span>
      <span className="whitespace-pre">{line.text}</span>
    </div>
  ))
}
