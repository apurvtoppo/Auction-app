// Mirrors backend/app/realtime/events.py, app/schemas/live.py, app/schemas/chat.py and
// app/schemas/realtime.py. Keep them in step.

import type { Role } from './types'
import type { Team } from './setup'

// ----- live state (the `state_sync` payload) -----

export type AuctionStatus = 'draft' | 'live' | 'paused' | 'completed'
export type AuctionPhase = 'idle' | 'showing' | 'bidding' | 'going_1' | 'going_2' | 'going_3' | 'closed'
export type LotStatus = 'available' | 'in_play' | 'sold' | 'unsold'

export interface LivePlayer {
  id: number
  auction_id: number
  position: number
  name: string
  category: string
  tier: string
  base_points: number
  is_captain: boolean
  photo_url?: string | null
  attributes: Record<string, unknown>
  status: LotStatus
  sold_team_id: number | null
  sold_points: number | null
}

export interface HighBid {
  team_id: number
  team_name: string
  amount: number
}

export interface LiveBid extends HighBid {
  id: number
  created_at: string
}

export interface TimerState {
  active: boolean
  running: boolean
  remaining_ms: number | null
  ends_at_ms: number | null
  server_time_ms: number
}

/** "Simulate bidders": bots bid for teams with no connected owner. */
export interface BotsState {
  enabled: boolean
  /** The teams the bots are playing right now. */
  team_ids: number[]
}

export type TickerKind = 'info' | 'player' | 'bid' | 'going' | 'sold' | 'unsold' | 'undo'

/** One line of the live ticker (plain text; render it as text). */
export interface TickerItem {
  id: number
  at_ms: number
  kind: TickerKind
  text: string
}

export interface LiveState {
  auction_id: number
  name: string
  /** classic, ipl, quiz or retro. */
  theme: string
  /** The admin's switch. Each viewer can still mute their own device. */
  sounds_enabled: boolean
  bots: BotsState
  status: AuctionStatus
  phase: AuctionPhase
  round: 'first' | 'unsold'
  increment: number
  timer_enabled: boolean
  timer_seconds: number
  /** null means late bids never add time. */
  late_bid_reset_seconds: number | null
  min_players: number
  max_players: number
  /** Max players per tier per team. */
  tier_limits: Record<string, number>
  player: LivePlayer | null
  high_bid: HighBid | null
  next_amount: number | null
  /** The clock ran out with a high bid: "SOLD", waiting for the auctioneer's Sell player. */
  sold_pending: boolean
  /** 1, 2 or 3 in the last 6 seconds of the clock (with a high bid), from the server's view. */
  going_call: number | null
  /** The live ticker, newest first. */
  ticker: TickerItem[]
  /** The next players in the first-round order (up to 5). */
  upcoming: LivePlayer[]
  /** Lowest base points among players still to come (used in the max-bid rule). */
  lowest_base_to_come: number
  /** Players still to come by position (GK, DEF, MID, FWD). */
  to_come_by_position: Record<string, number>
  /** Each team's view of the next bid while a player is on stage (the rivals board). */
  rivals: TeamBidView[]
  /** Newest first. */
  bids: LiveBid[]
  timer: TimerState
  players_left: number
  unsold_pool: LivePlayer[]
  can_open_unsold_round: boolean
  teams: Team[]
}

export interface TeamBidView {
  team_id: number
  can_bid: boolean
  max_bid: number
  reason: string | null
}

export interface BidEligibility {
  team_id: number | null
  can_bid: boolean
  reason: string | null
  next_amount: number | null
  max_bid: number | null
  points_left: number | null
}

// ----- chat -----

/** Plain text. Render it as text (React escapes it); never as HTML. */
export interface ChatMessage {
  id: number
  auction_id: number
  user_id: number
  author_name: string
  text: string
  created_at: string
}

export interface ChatHistory {
  messages: ChatMessage[]
  muted_user_ids: number[]
}

export interface Me {
  user_id: number
  display_name: string
  roles: Role[]
  muted: boolean
}

// ----- server -> client -----

export const STATE_EVENT_TYPES = [
  'auction_started',
  'auction_paused',
  'auction_resumed',
  'auction_ended',
  'lot_shown',
  'lot_started',
  'bid_placed',
  'bid_undone',
  'going',
  'bidding_closed',
  'lot_sold',
  'lot_unsold',
  'unsold_round_opened',
  'settings_changed',
  'team_updated',
  'bots_changed',
] as const
export type StateEventType = (typeof STATE_EVENT_TYPES)[number]

export interface StateEvent {
  type: StateEventType
  auction_id: number
  state: LiveState
}

export interface StateSyncEvent {
  type: 'state_sync'
  auction_id: number
  state: LiveState
  data: { chat: ChatHistory; you: Me }
}

export interface TimerTickEvent {
  type: 'timer_tick'
  auction_id: number
  data: { remaining_ms: number; ends_at_ms: number; server_time_ms: number }
}

export interface ChatMessageEvent {
  type: 'chat_message'
  auction_id: number
  data: { message: ChatMessage }
}

export interface ChatDeletedEvent {
  type: 'chat_deleted'
  auction_id: number
  data: { message_id: number }
}

export interface ChatMuteEvent {
  type: 'chat_muted' | 'chat_unmuted'
  auction_id: number
  data: { user_id: number; display_name: string }
}

export interface BidEligibilityReply {
  type: 'bid_eligibility'
  auction_id: number
  data: BidEligibility
}

export interface AckReply {
  type: 'ack'
  ref: string | null
}

export interface PongReply {
  type: 'pong'
  ref: string | null
}

export interface ErrorReply {
  type: 'error'
  ref: string | null
  status: number
  detail: string
}

export type ServerMessage =
  | StateEvent
  | StateSyncEvent
  | TimerTickEvent
  | ChatMessageEvent
  | ChatDeletedEvent
  | ChatMuteEvent
  | BidEligibilityReply
  | AckReply
  | PongReply
  | ErrorReply

// ----- client -> server -----

/** Values are the backend's ControlAction values. */
export const CONTROL_ACTIONS = {
  startAuction: 'start_auction',
  showPlayer: 'show_player',
  startBid: 'start_bid',
  sell: 'sell',
  unsold: 'mark_unsold',
  undoBid: 'undo_last_bid',
  pause: 'pause',
  resume: 'resume',
  unsoldRound: 'open_unsold_round',
  endAuction: 'end_auction',
} as const
export type ControlAction = (typeof CONTROL_ACTIONS)[keyof typeof CONTROL_ACTIONS]

export type Command =
  | { type: 'ping' }
  | { type: 'resync' }
  | { type: 'action'; action: ControlAction; player_id?: number | null }
  | { type: 'bid'; amount: number }
  | { type: 'chat_send'; text: string }
  | { type: 'chat_delete'; message_id: number }
  | { type: 'chat_mute'; user_id: number }
  | { type: 'chat_unmute'; user_id: number }

export type AuthCommand = { type: 'auth'; token: string }

/** WebSocket close codes the server uses. */
export const CLOSE_CODES = { unauthorised: 4401, notFound: 4404, tooSlow: 1013, tooBig: 1009 } as const

export function auctionSocketUrl(auctionId: number, location: Pick<Location, 'protocol' | 'host'>): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${location.host}/api/v1/auctions/${auctionId}/ws`
}

export function isStateEvent(message: ServerMessage): message is StateEvent {
  return (STATE_EVENT_TYPES as readonly string[]).includes(message.type)
}
