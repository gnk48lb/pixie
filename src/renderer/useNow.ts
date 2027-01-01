import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

/** The current time, refreshed every second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now)
  // Before the screen is painted: something that starts counting must not show an old time first.
  useLayoutEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

// One timer for everything that says how long ago something was: those move on by themselves.
let halfMinute = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function watch(listener: () => void) {
  if (listeners.size === 0) {
    halfMinute = Date.now()
    timer = setInterval(() => {
      halfMinute = Date.now()
      for (const each of listeners) each()
    }, 30_000)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) clearInterval(timer)
  }
}

/** The time, refreshed every half minute. */
export const useHalfMinute = (): number => useSyncExternalStore(watch, () => halfMinute)
