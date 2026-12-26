export interface ChecklistItem {
  done: boolean
  text: string
}

/** A widget is drawn as a task list when every line is a `☐` or `☑` item (pi's plan-mode example format). */
export function parseChecklist(lines: string[]): ChecklistItem[] | null {
  const items: ChecklistItem[] = []
  for (const line of lines) {
    if (line.trim() === '') continue
    const match = /^\s*([☐☑])\s*(.*)$/u.exec(line)
    if (!match) return null
    items.push({ done: match[1] === '☑', text: match[2]!.trim() })
  }
  return items.length > 0 ? items : null
}
