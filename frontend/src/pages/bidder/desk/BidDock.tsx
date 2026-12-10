import { useEffect } from 'react'

import type { LiveState } from '../../../api/realtime'
import type { Team } from '../../../api/setup'
import { points, type Clock, type LiveAuction } from '../../../hooks/useLiveAuction'

const R = 118
const CIRC = 2 * Math.PI * R

/** True when a key press belongs to a text field or an open pop-up, not to the bid shortcut. */
function typingOrDialog(target: EventTarget | null): boolean {
  if (document.querySelector('[role="dialog"]')) return true
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/**
 * The bid dock (ideas 1, 2 and earlier 2): pinned on the right, with the clock as a ring that
 * drains round the Bid button (green, amber, red), three Going dots, the keyboard shortcut
 * (Space or B) and a one-click "bid again" bar after being outbid. The server checks every bid.
 */
export function BidDock({ live, socket, team, clock, outbid }: { live: LiveState; socket: LiveAuction; team: Team; clock: Clock; outbid: boolean }) {
  const e = socket.eligibility
  const amount = e?.next_amount ?? live.next_amount
  const canBid = Boolean(e?.can_bid) && amount !== null && socket.status === 'open'
  const sending = socket.busy === 'bid'
  const reason = socket.status !== 'open' ? 'Reconnecting…' : (e?.reason ?? (e ? null : 'Checking your points…'))
  const leading = live.high_bid?.team_id === team.id

  const bid = () => {
    if (canBid && !sending && amount !== null) void socket.run('bid', { type: 'bid', amount })
  }

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || typingOrDialog(ev.target)) return
      if (ev.key === ' ' || ev.key.toLowerCase() === 'b') {
        ev.preventDefault()
        if (canBid && !sending && amount !== null) void socket.run('bid', { type: 'bid', amount })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canBid, sending, amount, socket])

  const fraction = clock.fraction ?? (live.player ? 1 : 0)
  const ring = clock.call === null ? (fraction > 0.25 ? '#22c55e' : '#f59e0b') : clock.call === 3 ? '#ef4444' : '#f97316'
  const sold = live.sold_pending && live.high_bid

  return (
    <section aria-label="Bid dock" className="space-y-3 rounded-2xl bg-emerald-950 p-4 text-white shadow-lg">
      <div className="flex items-center justify-between text-sm">
        <span className="truncate font-semibold">{team.name}</span>
        <span className="font-display text-lg font-extrabold tabular-nums">{points(team.points_left)} pts</span>
      </div>
      <div className="text-center">
        <p className="text-xs uppercase tracking-wide text-emerald-200">{live.high_bid ? `Current bid · ${leading ? 'You' : live.high_bid.team_name}` : 'Opening bid'}</p>
        <p className="font-display text-5xl font-extrabold tabular-nums">{live.player ? points(live.high_bid?.amount ?? live.player.base_points) : '-'}</p>
      </div>

      <div className="relative mx-auto aspect-square w-full max-w-[17rem]">
        <svg viewBox="0 0 260 260" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="130" cy="130" r={R} fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="14" />
          <circle
            cx="130"
            cy="130"
            r={R}
            fill="none"
            stroke={ring}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - fraction)}
            style={{ transition: 'stroke-dashoffset 0.2s linear, stroke 0.3s' }}
          />
        </svg>
        <button
          type="button"
          disabled={!canBid || sending}
          onClick={bid}
          aria-keyshortcuts="Space B"
          className="absolute inset-[11%] flex flex-col items-center justify-center rounded-full bg-emerald-500 font-display font-extrabold text-white shadow-lg shadow-black/30 transition active:scale-[0.97] disabled:bg-white/15 disabled:text-emerald-100 disabled:shadow-none"
        >
          <span className="text-4xl">{sending ? 'Bidding…' : amount === null ? 'Bid' : `Bid ${points(amount)}`}</span>
          <span className="mt-1 text-base font-bold opacity-90" aria-label="Time left">
            {sold ? 'SOLD' : clock.call ? `Going ${clock.call}…` : clock.seconds !== null ? `${clock.seconds} s left` : live.high_bid === null ? 'opening bid' : `+${points(live.increment)}`}
          </span>
          <span aria-hidden className="mt-2 flex gap-2">
            {[1, 2, 3].map((n) => (
              <span key={n} className={`h-2.5 w-2.5 rounded-full ${clock.call !== null && clock.call >= n ? (n === 3 ? 'bg-red-400' : 'bg-orange-300') : 'bg-white/30'}`} />
            ))}
          </span>
        </button>
      </div>

      {!canBid && reason && <p className="text-center text-sm text-emerald-100">{reason}</p>}
      {outbid && !socket.error && (
        <button
          type="button"
          onClick={bid}
          disabled={!canBid || sending}
          className="flex w-full items-center justify-between rounded-xl bg-amber-300 px-3 py-2 text-left font-bold text-amber-950 disabled:opacity-60"
          role="alert"
        >
          <span>⚠ Outbid by {live.high_bid?.team_name}</span>
          <span>{amount !== null ? `Bid ${points(amount)} ↵` : ''}</span>
        </button>
      )}
      {socket.error && (
        <p role="alert" className="rounded-xl bg-rose-100 px-3 py-2 text-center text-sm font-semibold text-rose-900">
          {socket.error}
        </p>
      )}
      <p className="text-center text-xs text-emerald-200">
        Press <kbd className="rounded border border-white/40 px-1.5 py-0.5 font-mono">Space</kbd> or{' '}
        <kbd className="rounded border border-white/40 px-1.5 py-0.5 font-mono">B</kbd> to bid · max bid now {e?.max_bid !== null && e?.max_bid !== undefined ? points(Math.max(0, e.max_bid)) : '-'}
      </p>
    </section>
  )
}
