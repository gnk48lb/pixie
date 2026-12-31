/** Small logs in Pincers' data folder, for finding out afterwards why something was slow or did nothing. */
import { appendFileSync, statSync, writeFileSync } from 'node:fs'

const MAX_LOG = 100 * 1024

/** Adds a dated line, starting the file over once it has grown long. */
export function logLine(file: string, line: string): void {
  try {
    let size = 0
    try {
      size = statSync(file).size
    } catch {
      // Not written yet.
    }
    const text = `${new Date().toISOString()} ${line}\n`
    if (size > MAX_LOG) writeFileSync(file, text)
    else appendFileSync(file, text)
  } catch {
    // The log is only a help.
  }
}
