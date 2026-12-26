import { useEffect, useState } from 'react'

/**
 * How long, in seconds, what was read from DocNet counts as fresh: a page opened again within it does not read it
 * again. The server applies it, so it holds across pages and people.
 */
export const freshSeconds = 60

/**
 * Reads what a page shows from DocNet again when the page opens, in the background: the page shows Suplika's copy at
 * once and reloads it if the refresh brought anything. key names what is shown (such as the IDs on the screen); a new
 * key refreshes again, and an empty one does nothing. Failures are quiet: the copy stays, and the page's refresh
 * button reports errors. Returns whether a refresh is running, for the button to show.
 */
export function useRefreshOnOpen(key: string, refresh: () => Promise<number>, onRefreshed: () => void): boolean {
  const [running, setRunning] = useState<string>()

  useEffect(() => {
    if (!key) return
    let current = true
    // A refresh starting is the effect's whole point, so it sets state on purpose.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRunning(key)
    refresh()
      .then((n) => {
        if (current && n > 0) onRefreshed()
      })
      .catch((err: unknown) => console.warn('refresh on open:', err))
      .finally(() => current && setRunning(undefined))
    return () => {
      current = false
    }
    // refresh and onRefreshed are new on every render; the key alone decides when to refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return running === key
}
