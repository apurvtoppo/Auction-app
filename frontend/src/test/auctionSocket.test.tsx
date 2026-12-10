import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { tokenStore } from '../api/client'
import type { LiveState, ServerMessage, StateSyncEvent } from '../api/realtime'
import { auctionSocketReducer, initialSocketState, remainingMs } from '../hooks/auctionSocketState'
import { RECONNECT_DELAYS_MS, useAuctionSocket } from '../hooks/useAuctionSocket'

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: { code: number; reason: string }) => void) | null = null

  readonly url: string

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  close(code = 1000) {
    this.serverClose(code)
  }

  // ----- test helpers -----
  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }

  serverClose(code: number, reason = '') {
    if (this.readyState === FakeWebSocket.CLOSED) return
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason })
  }
}

function liveState(overrides: Partial<LiveState> = {}): LiveState {
  return {
    auction_id: 7,
    name: 'Cup',
    theme: 'classic',
    sounds_enabled: true,
    bots: { enabled: false, team_ids: [] },
    status: 'live',
    phase: 'bidding',
    round: 'first',
    increment: 10,
    timer_enabled: true,
    timer_seconds: 60,
    late_bid_reset_seconds: null,
    min_players: 0,
    max_players: 5,
    tier_limits: {},
    player: null,
    high_bid: null,
    next_amount: 100,
    sold_pending: false,
    going_call: null,
    ticker: [],
    upcoming: [],
    lowest_base_to_come: 0,
    to_come_by_position: {},
    rivals: [],
    bids: [],
    timer: { active: false, running: false, remaining_ms: null, ends_at_ms: null, server_time_ms: 1000 },
    players_left: 3,
    unsold_pool: [],
    can_open_unsold_round: false,
    teams: [],
    ...overrides,
  }
}

function sync(overrides: Partial<LiveState> = {}): StateSyncEvent {
  return {
    type: 'state_sync',
    auction_id: 7,
    state: liveState(overrides),
    data: {
      chat: { messages: [], muted_user_ids: [] },
      you: { user_id: 3, display_name: 'Watcher', roles: ['spectator'], muted: false },
    },
  }
}

const latest = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.useFakeTimers()
  tokenStore.set('jwt-123')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useAuctionSocket', () => {
  it('sends the token first, then shows the state_sync', () => {
    const { result } = renderHook(() => useAuctionSocket(7))
    expect(latest().url).toBe('ws://localhost:3000/api/v1/auctions/7/ws')
    expect(result.current.status).toBe('connecting')
    act(() => latest().open())
    expect(latest().sent[0]).toEqual({ type: 'auth', token: 'jwt-123' })
    act(() => latest().receive(sync({ phase: 'showing' })))
    expect(result.current.status).toBe('open')
    expect(result.current.live?.phase).toBe('showing')
    expect(result.current.me?.display_name).toBe('Watcher')
  })

  it('reconnects with backoff and resyncs after the connection drops', () => {
    const { result } = renderHook(() => useAuctionSocket(7))
    act(() => {
      latest().open()
      latest().receive(sync())
    })
    act(() => latest().serverClose(1006))
    expect(result.current.status).toBe('reconnecting')
    expect(FakeWebSocket.instances).toHaveLength(1)
    act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[0]))
    expect(FakeWebSocket.instances).toHaveLength(2)
    act(() => {
      latest().serverClose(1006) // the second try fails too: wait longer
    })
    act(() => vi.advanceTimersByTime(RECONNECT_DELAYS_MS[1] - 1))
    expect(FakeWebSocket.instances).toHaveLength(2)
    act(() => vi.advanceTimersByTime(1))
    expect(FakeWebSocket.instances).toHaveLength(3)
    act(() => {
      latest().open()
      latest().receive(sync({ phase: 'closed' }))
    })
    expect(result.current.status).toBe('open')
    expect(result.current.live?.phase).toBe('closed')
  })

  it('stops for good when the server says the login is bad', () => {
    const { result } = renderHook(() => useAuctionSocket(7))
    act(() => latest().open())
    act(() => latest().serverClose(4401, 'Please log in.'))
    act(() => vi.advanceTimersByTime(60_000))
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(result.current.status).toBe('closed')
    expect(result.current.fatal).toBe('Your login has expired. Please log in again.')
  })

  it('resolves commands on ack and rejects them with the server reason', async () => {
    const { result } = renderHook(() => useAuctionSocket(7))
    act(() => {
      latest().open()
      latest().receive(sync())
    })
    let first!: Promise<void>
    let second!: Promise<void>
    act(() => {
      first = result.current.send({ type: 'bid', amount: 100 })
      second = result.current.send({ type: 'bid', amount: 100 })
    })
    const [a, b] = latest().sent.slice(1) as { ref: string }[]
    expect(a).toEqual({ type: 'bid', amount: 100, ref: a.ref })
    act(() => {
      latest().receive({ type: 'ack', ref: a.ref })
      latest().receive({ type: 'error', ref: b.ref, status: 409, detail: 'You were outbid.' })
    })
    await expect(first).resolves.toBeUndefined()
    await expect(second).rejects.toThrow('You were outbid.')
  })

  it('refuses to send while disconnected', async () => {
    const { result } = renderHook(() => useAuctionSocket(7))
    await expect(result.current.send({ type: 'ping' })).rejects.toThrow('Not connected')
  })

  it('closes the socket when unmounted and does not reconnect', () => {
    const { unmount } = renderHook(() => useAuctionSocket(7))
    act(() => latest().open())
    unmount()
    act(() => vi.advanceTimersByTime(60_000))
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(latest().readyState).toBe(FakeWebSocket.CLOSED)
  })
})

describe('auctionSocketReducer', () => {
  const at = 5000
  const start = auctionSocketReducer(initialSocketState, { kind: 'message', message: sync(), receivedAt: at })

  it('replaces the state on every state event', () => {
    const next = auctionSocketReducer(start, {
      kind: 'message',
      message: { type: 'bid_placed', auction_id: 7, state: liveState({ high_bid: { team_id: 1, team_name: 'A', amount: 100 } }) },
      receivedAt: at,
    })
    expect(next.live?.high_bid?.amount).toBe(100)
    expect(next.log[0]).toMatchObject({ type: 'bid_placed', summary: 'live · bidding · no player · 100 by A' })
  })

  it('adds, de-duplicates and deletes chat messages, and tracks my mute', () => {
    const message = { id: 1, auction_id: 7, user_id: 3, author_name: 'W', text: '<b>hi</b>', created_at: '' }
    let s = auctionSocketReducer(start, { kind: 'message', message: { type: 'chat_message', auction_id: 7, data: { message } }, receivedAt: at })
    s = auctionSocketReducer(s, { kind: 'message', message: { type: 'chat_message', auction_id: 7, data: { message } }, receivedAt: at })
    expect(s.chat).toEqual([message])
    s = auctionSocketReducer(s, { kind: 'message', message: { type: 'chat_muted', auction_id: 7, data: { user_id: 3, display_name: 'W' } }, receivedAt: at })
    expect(s.me?.muted).toBe(true)
    expect(s.mutedUserIds).toEqual([3])
    s = auctionSocketReducer(s, { kind: 'message', message: { type: 'chat_deleted', auction_id: 7, data: { message_id: 1 } }, receivedAt: at })
    expect(s.chat).toEqual([])
  })

  it('counts down from the server clock, corrected for clock offset', () => {
    // The server's clock is 2 s ahead of ours.
    const tick = auctionSocketReducer(
      auctionSocketReducer(initialSocketState, {
        kind: 'message',
        message: sync({ timer: { active: true, running: true, remaining_ms: 30_000, ends_at_ms: 40_000, server_time_ms: 10_000 } }),
        receivedAt: 8_000,
      }),
      { kind: 'message', message: { type: 'timer_tick', auction_id: 7, data: { remaining_ms: 29_000, ends_at_ms: 40_000, server_time_ms: 11_000 } }, receivedAt: 9_000 },
    )
    expect(tick.clockOffsetMs).toBe(2_000)
    expect(remainingMs(tick.timer, tick.clockOffsetMs, 9_500)).toBe(28_500)
    expect(remainingMs(tick.timer, tick.clockOffsetMs, 99_000)).toBe(0)
    expect(remainingMs(null, 0, 0)).toBeNull()
  })
})
