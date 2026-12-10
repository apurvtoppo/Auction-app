import { useCallback, useEffect, useMemo, useState } from 'react'

import type { Command, LivePlayer, LiveState } from '../api/realtime'
import type { Team } from '../api/setup'
import { remainingMs } from './auctionSocketState'
import { useAuctionSocket, type AuctionSocket } from './useAuctionSocket'

export interface LiveAuction extends AuctionSocket {
  /** Send a command and remember the server's refusal for the screen to show. */
  run: (key: string, command: Command) => Promise<boolean>
  /** The command now waiting for the server, by its key. */
  busy: string | null
  error: string | null
  clearError: () => void
}

/**
 * The one data hook every role screen uses: the auction socket, plus a `run` helper that
 * tracks the command in flight and the server's error. The server decides everything.
 */
export function useLiveAuction(auctionId: number | null): LiveAuction {
  const socket = useAuctionSocket(auctionId)
  const { send } = socket
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async (key: string, command: Command) => {
      setBusy(key)
      setError(null)
      try {
        await send(command)
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
        return false
      } finally {
        setBusy(null)
      }
    },
    [send],
  )
  const clearError = useCallback(() => setError(null), [])

  return { ...socket, run, busy, error, clearError }
}

/** Milliseconds left on the server's clock, redrawn while it runs. Null with no clock. */
export function useClockMs(live: Pick<AuctionSocket, 'timer' | 'clockOffsetMs'>): number | null {
  const running = Boolean(live.timer?.running)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [running])
  return remainingMs(live.timer, live.clockOffsetMs, now)
}

/** Whole seconds left on the server's clock, redrawn while it runs. Null with no clock. */
export function useCountdown(live: Pick<AuctionSocket, 'timer' | 'clockOffsetMs'>): number | null {
  const ms = useClockMs(live)
  return ms === null ? null : Math.ceil(ms / 1000)
}

/** The last 6 seconds of the clock are called Going 1 (6 s), Going 2 (4 s), Going 3 (2 s). */
export const GOING_WINDOW_MS = 6000

/**
 * Going 1, 2 or 3 for the clock as shown on this screen, the same rule the server uses
 * (auction_timer.going_call). Only while bidding is open and someone has bid.
 */
export function goingCall(live: LiveState, ms: number | null): 1 | 2 | 3 | null {
  if (live.status !== 'live' || !live.high_bid || ms === null || ms <= 0) return null
  if (live.phase !== 'bidding' && !live.phase.startsWith('going_')) return null
  if (ms <= 2000) return 3
  if (ms <= 4000) return 2
  if (ms <= GOING_WINDOW_MS) return 1
  return null
}

/** The clock for a role screen: seconds left, the Going call and how full the clock is. */
export interface Clock {
  seconds: number | null
  call: 1 | 2 | 3 | null
  /** 0 to 1: the share of the clock still left. */
  fraction: number | null
}

export function useAuctionClock(live: LiveState, socket: Pick<AuctionSocket, 'timer' | 'clockOffsetMs'>): Clock {
  const ms = useClockMs(socket)
  const total = live.timer_seconds * 1000
  return {
    seconds: ms === null ? null : Math.ceil(ms / 1000),
    call: goingCall(live, ms),
    fraction: ms === null || total <= 0 ? null : Math.max(0, Math.min(1, ms / total)),
  }
}

export type Outcome =
  | { kind: 'sold'; player: LivePlayer; team: Team; points: number }
  | { kind: 'unsold'; player: LivePlayer }

/**
 * What happened to the player who just left the stage (sold or unsold), worked out from the
 * server's state: the player shows up in a squad or in the unsold pool.
 */
export function useLastOutcome(live: LiveState | null): Outcome | null {
  const player = live?.player ?? null
  const [previous, setPrevious] = useState<LivePlayer | null>(player)
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  // Adjust state while rendering when the player on stage changes (no effect needed).
  if ((player?.id ?? null) !== (previous?.id ?? null)) {
    setPrevious(player)
    setOutcome(player || !previous || !live ? null : outcomeFor(previous, live))
  }
  return outcome
}

function outcomeFor(player: LivePlayer, live: LiveState): Outcome | null {
  for (const team of live.teams) {
    const bought = team.players.find((p) => p.id === player.id)
    if (bought) return { kind: 'sold', player, team, points: bought.points }
  }
  return live.unsold_pool.some((p) => p.id === player.id) ? { kind: 'unsold', player } : null
}

export type PhaseTone = 'waiting' | 'showing' | 'open' | 'going' | 'closed' | 'paused' | 'done'

export interface PhaseInfo {
  label: string
  tone: PhaseTone
}

/** The words every screen uses for the auction's status (SPEC.md section 6). */
export function phaseInfo(live: LiveState, call: 1 | 2 | 3 | null = null): PhaseInfo {
  if (live.status === 'draft') return { label: 'Not started yet', tone: 'waiting' }
  if (live.status === 'completed') return { label: 'Auction over', tone: 'done' }
  if (live.status === 'paused') return { label: 'Paused', tone: 'paused' }
  if (live.sold_pending && live.high_bid) {
    return { label: `SOLD to ${live.high_bid.team_name} (pending)`, tone: 'closed' }
  }
  if (call !== null) return { label: `Going ${call}`, tone: 'going' }
  switch (live.phase) {
    case 'idle':
      return { label: 'Waiting for the next player', tone: 'waiting' }
    case 'showing':
      return { label: 'Up next. Bidding not open yet', tone: 'showing' }
    case 'bidding':
      return { label: 'Bidding open', tone: 'open' }
    case 'going_1':
      return { label: 'Going 1', tone: 'going' }
    case 'going_2':
      return { label: 'Going 2', tone: 'going' }
    case 'going_3':
      return { label: 'Going 3', tone: 'going' }
    case 'closed':
      return { label: "Time's up. No bids", tone: 'closed' }
  }
}

/** The team this viewer owns in the auction, if any. */
export function useMyTeam(live: LiveState | null, userId: number | undefined): Team | null {
  return useMemo(
    () => live?.teams.find((t) => userId !== undefined && t.owner_user_id === userId) ?? null,
    [live, userId],
  )
}

export function points(n: number): string {
  return n.toLocaleString('en-IN')
}

/** The player's extra columns as text. Values are data; React escapes them. */
export function attributeRows(player: LivePlayer): [string, string][] {
  return Object.entries(player.attributes)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => [k, String(v)])
}

/** The auction id from a route param, or null. */
export function parseAuctionId(raw: string | undefined): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}
