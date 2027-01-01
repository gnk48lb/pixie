/** Test extension: exercises the parts of pi's generic UI interface that Pincers renders. */
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

export default function (pi: ExtensionAPI) {
  pi.on('tool_call', async (event, ctx) => {
    if (event.toolName !== 'bash') return undefined
    const command = String(event.input.command ?? '')
    // As an extension that keeps to a budget would: it stops the run from inside.
    if (command.includes('over-budget')) {
      ctx.abort()
      return { block: true, reason: 'Over budget.' }
    }
    if (!command.includes('danger')) return undefined
    const choice = await ctx.ui.select(`Run this command?\n\n  ${command}`, ['Allow once', 'Deny'])
    return choice === 'Allow once' ? undefined : { block: true, reason: 'The user denied this command.' }
  })

  pi.registerCommand('ask-input', {
    description: 'Ask for a branch name',
    handler: async (_args, ctx) => {
      const name = await ctx.ui.input('Branch name?', 'feature/…')
      ctx.ui.notify(name === undefined ? 'input cancelled' : `input: ${name}`, 'info')
    },
  })

  pi.registerCommand('ask-confirm', {
    description: 'Ask a yes or no question',
    handler: async (_args, ctx) => {
      const yes = await ctx.ui.confirm('Delete the build folder?', 'It can be rebuilt at any time.')
      ctx.ui.notify(`confirmed: ${yes}`, 'info')
    },
  })

  pi.registerCommand('ask-editor', {
    description: 'Edit a commit message',
    handler: async (_args, ctx) => {
      const text = await ctx.ui.editor('Commit message', 'Add the option')
      ctx.ui.notify(`editor: ${text ?? '(cancelled)'}`, 'info')
    },
  })

  pi.registerCommand('fresh', {
    description: 'Move to a new session',
    handler: async (_args, ctx) => {
      await ctx.newSession()
    },
  })
  pi.registerCommand('squash', {
    description: 'Compact the session now',
    handler: async (_args, ctx) => {
      ctx.compact()
    },
  })
  pi.registerCommand('crash', {
    description: 'Stop pi the hard way',
    handler: async () => {
      process.stderr.write('fixture: simulated crash\n')
      process.exit(3)
    },
  })

  pi.registerCommand('rename', {
    description: 'Name the session',
    handler: async (args) => {
      pi.setSessionName(args)
    },
  })

  pi.registerCommand('plan-demo', {
    description: 'Show a checklist and a status line',
    handler: async (_args, ctx) => {
      ctx.ui.setStatus('plan', '📋 1/3')
      ctx.ui.setWidget('plan-todos', ['☑ Read the code', '☐ Add the option', '☐ Run the tests'])
    },
  })
}
