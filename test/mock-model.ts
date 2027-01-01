/**
 * A stand-in for a model provider: an OpenAI chat-completions endpoint that streams scripted turns.
 * Tests use it so that a real pi runs without any account or network.
 */
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { NAMING_PROMPT } from '../src/main/naming.ts'

export interface Turn {
  thinking?: string
  text?: string
  tools?: { name: string; args: Record<string, unknown> }[]
  /** Pause between chunks, so a test can act in the middle of a turn. */
  delayMs?: number
}

export interface ChatMessage {
  role: string
  content: unknown
}

/** A request for a session's title, which Pincers makes beside the conversation. */
export interface TitleRequest {
  model: string
  messages: ChatMessage[]
  tools: unknown
}

export interface MockModel {
  url: string
  /** Turns to play, one per request. With none left the model answers "Done." */
  queue(...turns: Turn[]): void
  /** The messages of every request so far. */
  requests: ChatMessage[][]
  /** Which model each of those asked for. */
  models: string[]
  /**
   * Answers to requests for a title, one each; `status` refuses the request. With none left the answer is
   * empty, which gives no title, so that sessions are only renamed where a test asks for it. These requests
   * take no turns and are not among `requests`.
   */
  titles: (Turn & { status?: number })[]
  titleRequests: TitleRequest[]
  close(): Promise<void>
}

const CHUNK = 12

function pieces(text: string): string[] {
  const points = Array.from(text)
  const list: string[] = []
  for (let at = 0; at < points.length; at += CHUNK) list.push(points.slice(at, at + CHUNK).join(''))
  return list
}

export async function startMockModel(): Promise<MockModel> {
  const turns: Turn[] = []
  const requests: ChatMessage[][] = []
  const models: string[] = []
  const titles: MockModel['titles'] = []
  const titleRequests: TitleRequest[] = []
  // Told apart by the instructions, whose first line is enough.
  const naming = JSON.stringify(NAMING_PROMPT.split('\n')[0]).slice(1, -1)
  let calls = 0

  async function play(turn: Turn, model: string, response: ServerResponse): Promise<void> {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const base = { id: 'chat', object: 'chat.completion.chunk', created: 0, model }
    const write = async (delta: object, finish: string | null = null) => {
      if (turn.delayMs) await new Promise((resolve) => setTimeout(resolve, turn.delayMs))
      if (!response.writableEnded && !response.destroyed) {
        response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
      }
    }
    for (const piece of pieces(turn.thinking ?? '')) await write({ reasoning_content: piece })
    for (const piece of pieces(turn.text ?? '')) await write({ content: piece })
    for (const [index, tool] of (turn.tools ?? []).entries()) {
      const id = `call_${++calls}`
      await write({ tool_calls: [{ index, id, type: 'function', function: { name: tool.name, arguments: '' } }] })
      for (const piece of pieces(JSON.stringify(tool.args))) {
        await write({ tool_calls: [{ index, function: { arguments: piece } }] })
      }
    }
    await write({}, turn.tools?.length ? 'tool_calls' : 'stop')
    if (response.destroyed) return
    const output = Math.ceil(((turn.text ?? '') + (turn.thinking ?? '')).length / 4) + 1
    const usage = { prompt_tokens: 1200, completion_tokens: output, total_tokens: 1200 + output }
    response.end(`data: ${JSON.stringify({ ...base, choices: [], usage })}\n\ndata: [DONE]\n\n`)
  }

  const server = createServer((request, response) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) {
        response.writeHead(404).end()
        return
      }
      const { model, messages, tools } = JSON.parse(body) as { model: string; messages: ChatMessage[]; tools?: unknown }
      if (messages.some((message) => message.role !== 'user' && JSON.stringify(message.content).includes(naming))) {
        titleRequests.push({ model, messages, tools })
        const { status, ...turn } = titles.shift() ?? {}
        if (status) response.writeHead(status).end(JSON.stringify({ error: { message: 'No title today.' } }))
        else void play(turn, model, response)
        return
      }
      requests.push(messages)
      models.push(model)
      void play(turns.shift() ?? { text: 'Done.' }, model, response)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    queue: (...more) => void turns.push(...more),
    requests,
    models,
    titles,
    titleRequests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
