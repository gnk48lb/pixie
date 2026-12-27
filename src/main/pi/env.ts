/** The user's environment, minus what Electron and the dev server added: the agent's commands inherit it. */
export function piEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const result = { ...env }
  for (const key of Object.keys(result)) {
    if (/^(ELECTRON_|VITE_)/i.test(key)) delete result[key]
  }
  // electron-vite marks a NODE_ENV it set itself; one the user set stays.
  if (result.NODE_ENV_ELECTRON_VITE) {
    delete result.NODE_ENV_ELECTRON_VITE
    delete result.NODE_ENV
  }
  return result
}
