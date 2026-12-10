import type { LiveState, ServerMessage, StateSyncEvent } from '../api/realtime'
import type { Team } from '../api/setup'

/** A WebSocket stand-in the tests drive by hand. */
export class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  sent: Record<string, unknown>[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: { code: number; reason: string }) => void) | null = null
  readonly url: string

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>)
  }

  close(code = 1000) {
    if (this.readyState === FakeWebSocket.CLOSED) return
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.({ code, reason: '' })
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }

  /** Answer the last command with an ack (or an error). */
  reply(detail?: string) {
    const last = this.sent[this.sent.length - 1]
    const ref = (last?.ref as string | undefined) ?? null
    this.receive(detail ? { type: 'error', ref, status: 409, detail } : { type: 'ack', ref })
  }

  commands() {
    return this.sent.filter((m) => m.type !== 'auth' && m.type !== 'ping')
  }
}

export const latestSocket = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]

export function team(overrides: Partial<Team> = {}): Team {
  return {
    id: 11,
    auction_id: 7,
    name: 'Lions',
    colour: '#dc2626',
    logo: '🦁',
    points_budget: 1000,
    points_left: 880,
    owner_user_id: 2,
    owner_name: 'Asha',
    players: [
      { id: 5, name: 'Cap One', tier: 'A', points: 0, is_captain: true },
      { id: 6, name: 'Bought Bo', tier: 'B', points: 120, is_captain: false },
    ],
    ...overrides,
  }
}

export function liveState(overrides: Partial<LiveState> = {}): LiveState {
  return {
    auction_id: 7,
    name: 'Office Cup',
    theme: 'classic',
    sounds_enabled: true,
    bots: { enabled: false, team_ids: [] },
    status: 'live',
    phase: 'idle',
    round: 'first',
    increment: 10,
    timer_enabled: true,
    timer_seconds: 60,
    late_bid_reset_seconds: null,
    min_players: 2,
    max_players: 5,
    tier_limits: { A: 1 },
    player: null,
    high_bid: null,
    next_amount: null,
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
    teams: [team(), team({ id: 12, name: 'Tigers', owner_user_id: 3, owner_name: 'Bala', points_left: 1000, players: [] })],
    ...overrides,
  }
}

export const player = {
  id: 9,
  auction_id: 7,
  position: 4,
  name: 'Rafa Example',
  category: 'Forward',
  tier: 'A',
  base_points: 100,
  is_captain: false,
  attributes: { Team: 'Blue', Note: '<img src=x onerror=alert(1)>' },
  status: 'in_play' as const,
  sold_team_id: null,
  sold_points: null,
}

export function sync(state: LiveState, you: { user_id: number; roles: string[] }): StateSyncEvent {
  return {
    type: 'state_sync',
    auction_id: 7,
    state,
    data: {
      chat: { messages: [], muted_user_ids: [] },
      you: { user_id: you.user_id, display_name: 'Someone', roles: you.roles as StateSyncEvent['data']['you']['roles'], muted: false },
    },
  }
}
