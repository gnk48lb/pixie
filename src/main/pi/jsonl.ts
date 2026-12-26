import { StringDecoder } from 'node:string_decoder'

/**
 * Splits a byte stream into records on LF only. Node's readline also splits on U+2028 and U+2029,
 * which are valid inside JSON strings.
 */
export function createLineSplitter(onLine: (line: string) => void) {
  const decoder = new StringDecoder('utf8')
  let buffer = ''
  const emit = (line: string) => onLine(line.endsWith('\r') ? line.slice(0, -1) : line)
  return {
    push(chunk: Buffer) {
      const text = decoder.write(chunk)
      let start = 0
      for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
        const line = buffer + text.slice(start, end)
        buffer = ''
        start = end + 1
        emit(line)
      }
      buffer += text.slice(start)
    },
    end() {
      const line = buffer + decoder.end()
      buffer = ''
      if (line !== '') emit(line)
    },
  }
}
