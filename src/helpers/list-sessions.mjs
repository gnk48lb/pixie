// Prints the sessions pi has saved, as JSON. Node runs this in a process of its own (see
// ../main/sessions.ts), so Pincers lists sessions with pi's own code without loading pi into the app.
import { pathToFileURL } from 'node:url'

const [pi, sessionDir] = process.argv.slice(2)
const { SessionManager } = await import(pathToFileURL(pi).href)
const sessions = await SessionManager.listAll(sessionDir || undefined)
// pi says "(no messages)" for a session without any typed text, such as one that began with an image.
const title = ({ name, firstMessage, messageCount }) =>
  name || (firstMessage === '(no messages)' ? (messageCount ? 'Untitled' : 'New session') : firstMessage)
const list = sessions
  .filter((session) => session.cwd)
  .map((session) => ({
    file: session.path,
    dir: session.cwd,
    title: title(session).replace(/\s+/g, ' ').trim().slice(0, 120),
    modified: session.modified.getTime(),
  }))
// Anything pi left open must not keep this process alive.
process.stdout.write(JSON.stringify(list), () => process.exit(0))
