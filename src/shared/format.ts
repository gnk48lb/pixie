/** `72000` → `1m 12s`. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`
}

/** `1234` → `1.2k`. */
export function formatCount(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0).replace(/\.0$/, '')}k`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

/** Rough token count for text that has no reported usage yet: CJK is about a token a character, Latin four. */
export function estimateTokens(text: string): number {
  let wide = 0
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 0x2e7f) wide += 1
  return wide + (text.length - wide) / 4
}

export const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

/** How long ago, in one short word: `now`, `5m`, `2h`, `3d`, `2w`, `4mo`, `1y`. */
export function formatAge(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  if (days < 30) return `${Math.floor(days / 7)}w`
  return days < 365 ? `${Math.floor(days / 30)}mo` : `${Math.floor(days / 365)}y`
}

/** How long ago in words, for under a message: `just now`, `5 minutes ago`, `4 days ago`. */
export function formatAgo(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  const days = Math.floor(minutes / 1440)
  const [count, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : days < 1
        ? [Math.floor(minutes / 60), 'hour']
        : days < 7
          ? [days, 'day']
          : days < 30
            ? [Math.floor(days / 7), 'week']
            : days < 365
              ? [Math.floor(days / 30), 'month']
              : [Math.floor(days / 365), 'year']
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`
}

/**
 * The full date and time, on a 24-hour clock. The language has to be passed: left to itself, Intl in
 * Electron writes English whatever language the system is in.
 */
export const formatDateTime = (at: number, language: string): string =>
  // The parts are listed rather than `dateStyle: 'long'`, which turns into digits only for some languages
  // once the clock is chosen.
  new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at)

/** Pincers shows no money: amounts such as `$0.0004` are taken out of the lines extensions put in the status row. */
export function withoutAmounts(text: string): string {
  const stripped = text.replace(/\$\s?\d[\d,]*(\.\d+)?[kKmM]?(?![\w.])/g, '')
  if (stripped === text) return text
  return stripped
    .replace(/\s{2,}/g, ' ')
    .replace(/(·\s*){2,}/g, '· ')
    .replace(/^[\s·]+|[\s·]+$/g, '')
}
