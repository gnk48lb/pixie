// CSI, OSC and single-character escape sequences, as extensions emit them for terminal colors and links.
const ESCAPE = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)?|\[[0-?]*[ -/]*[@-~]|[ -/]*[0-~])/g
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g

export function stripAnsi(text: string): string {
  return text.replace(ESCAPE, '').replace(CONTROL, '')
}
