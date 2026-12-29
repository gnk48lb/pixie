/** The test machine's environment without credentials or proxies, so a test can never reach a real model. */
const DROP =
  /(_KEY|_TOKEN|_SECRET|_PROXY|^proxy|^AWS_|^ANTHROPIC|^OPENAI|^GOOGLE|^GEMINI|^AZURE|^PI_|^GIT_|^ELECTRON_)/i

export function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !DROP.test(key)))
  return { ...env, PI_OFFLINE: '1', NO_PROXY: '127.0.0.1,localhost', ...extra }
}
