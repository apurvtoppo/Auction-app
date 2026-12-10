import { useCallback, useEffect, useRef, useState } from 'react'

import type { LiveState } from '../../../api/realtime'

const KEY = 'auction.awayAlerts'

function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

/**
 * Alerts for a bidder who is in another tab or window (bidder PC idea 7): the tab title
 * flashes and, if the browser allows it, a desktop notification pops up when the team is
 * outbid or a starred player comes on stage. Switched on by the bidder, remembered per browser.
 */
export function useAwayAlerts(live: LiveState, outbid: boolean, starred: Set<number>) {
  const [enabled, setEnabledState] = useState(() => localStorage.getItem(KEY) === '1')
  const baseTitle = useRef(document.title)

  const setEnabled = useCallback(async (on: boolean) => {
    if (on && notificationsSupported() && Notification.permission === 'default') {
      try {
        await Notification.requestPermission()
      } catch {
        // The tab title still flashes without notifications.
      }
    }
    localStorage.setItem(KEY, on ? '1' : '0')
    setEnabledState(on)
  }, [])

  const alert = useCallback(
    (title: string, body: string) => {
      if (!enabled || !document.hidden) return
      let flip = false
      const id = window.setInterval(() => {
        flip = !flip
        document.title = flip ? `🔴 ${title}` : baseTitle.current
      }, 900)
      const stop = () => {
        window.clearInterval(id)
        document.title = baseTitle.current
        document.removeEventListener('visibilitychange', stop)
      }
      document.addEventListener('visibilitychange', stop)
      if (notificationsSupported() && Notification.permission === 'granted') {
        try {
          new Notification(title, { body, tag: 'cfl-auction' })
        } catch {
          // Some browsers only allow notifications from a service worker.
        }
      }
    },
    [enabled],
  )

  const playerId = live.player?.id ?? null
  const playerName = live.player?.name ?? ''
  useEffect(() => {
    if (outbid && live.high_bid) {
      alert('OUTBID!', `${live.high_bid.team_name} bid ${live.high_bid.amount} on ${playerName}. Next bid ${live.next_amount ?? ''}.`)
    }
  }, [outbid, live.high_bid, live.next_amount, playerName, alert])
  useEffect(() => {
    if (playerId !== null && starred.has(playerId)) alert(`⭐ ${playerName} is up`, 'A player on your watchlist is on stage.')
  }, [playerId, playerName, starred, alert])

  return { enabled, setEnabled, supported: notificationsSupported() }
}
