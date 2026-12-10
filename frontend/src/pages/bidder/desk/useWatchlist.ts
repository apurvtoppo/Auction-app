import { useCallback, useState } from 'react'

/** Players this bidder starred, kept in this browser per auction. */
export function useWatchlist(auctionId: number): { starred: Set<number>; toggle: (playerId: number) => void } {
  const key = `auction.watchlist.${auctionId}`
  const [starred, setStarred] = useState<Set<number>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
      return new Set(Array.isArray(raw) ? raw.filter((x): x is number => typeof x === 'number') : [])
    } catch {
      return new Set()
    }
  })
  const toggle = useCallback(
    (playerId: number) => {
      setStarred((old) => {
        const next = new Set(old)
        if (next.has(playerId)) next.delete(playerId)
        else next.add(playerId)
        try {
          localStorage.setItem(key, JSON.stringify([...next]))
        } catch {
          // Private mode: the stars last until the page reloads.
        }
        return next
      })
    },
    [key],
  )
  return { starred, toggle }
}
