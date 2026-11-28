import {
  isStateEvent,
  type BidEligibility,
  type ChatMessage,
  type LiveState,
  type Me,
  type ServerMessage,
  type TimerState,
} from '../api/realtime'

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface LoggedEvent {
  seq: number
  at: number
  type: string
  summary: string
}

export interface AuctionSocketState {
  status: ConnectionStatus
  /** The server's live state. Null until the first `state_sync`. */
  live: LiveState | null
  /** Latest clock from the server (state or timer_tick). */
  timer: TimerState | null
  /** Server time minus local time, so countdowns match the server's clock. */
  clockOffsetMs: number
  chat: ChatMessage[]
  mutedUserIds: number[]
  me: Me | null
  /** Bidders only: can my team make the next bid? */
  eligibility: BidEligibility | null
  /** Set when the server refused the connection for good (logged out, no such auction). */
  fatal: string | null
  /** Recent messages, newest first, for the debug page. */
  log: LoggedEvent[]
  seq: number
}

export type SocketAction =
  | { kind: 'reset' }
  | { kind: 'status'; status: ConnectionStatus }
  | { kind: 'message'; message: ServerMessage; receivedAt: number }
  | { kind: 'fatal'; reason: string }

export const CHAT_LIMIT = 50
export const LOG_LIMIT = 200

export const initialSocketState: AuctionSocketState = {
  status: 'connecting',
  live: null,
  timer: null,
  clockOffsetMs: 0,
  chat: [],
  mutedUserIds: [],
  me: null,
  eligibility: null,
  fatal: null,
  log: [],
  seq: 0,
}

function summarise(message: ServerMessage): string {
  if (message.type === 'state_sync' || isStateEvent(message)) {
    const s = message.state
    const high = s.high_bid ? `${s.high_bid.amount} by ${s.high_bid.team_name}` : 'no bids'
    return `${s.status} · ${s.phase} · ${s.player?.name ?? 'no player'} · ${high}`
  }
  switch (message.type) {
    case 'timer_tick':
      return `${Math.ceil(message.data.remaining_ms / 1000)} s left`
    case 'chat_message':
      return `${message.data.message.author_name}: ${message.data.message.text}`
    case 'chat_deleted':
      return `message ${message.data.message_id} deleted`
    case 'chat_muted':
    case 'chat_unmuted':
      return message.data.display_name
    case 'bid_eligibility':
      return message.data.can_bid ? `can bid ${message.data.next_amount}` : (message.data.reason ?? 'cannot bid')
    case 'error':
      return `${message.status}: ${message.detail}`
    default:
      return message.ref ?? ''
  }
}

function withLog(state: AuctionSocketState, message: ServerMessage, at: number): AuctionSocketState {
  const seq = state.seq + 1
  const entry: LoggedEvent = { seq, at, type: message.type, summary: summarise(message) }
  return { ...state, seq, log: [entry, ...state.log].slice(0, LOG_LIMIT) }
}

function applyMessage(state: AuctionSocketState, message: ServerMessage, at: number): AuctionSocketState {
  if (message.type === 'state_sync') {
    return {
      ...state,
      status: 'open',
      fatal: null,
      live: message.state,
      timer: message.state.timer,
      clockOffsetMs: message.state.timer.server_time_ms - at,
      chat: message.data.chat.messages.slice(-CHAT_LIMIT),
      mutedUserIds: message.data.chat.muted_user_ids,
      me: message.data.you,
    }
  }
  if (isStateEvent(message)) {
    return {
      ...state,
      live: message.state,
      timer: message.state.timer,
      clockOffsetMs: message.state.timer.server_time_ms - at,
    }
  }
  switch (message.type) {
    case 'timer_tick':
      if (!state.timer) return state
      return {
        ...state,
        timer: { ...state.timer, remaining_ms: message.data.remaining_ms, ends_at_ms: message.data.ends_at_ms },
        clockOffsetMs: message.data.server_time_ms - at,
      }
    case 'chat_message':
      if (state.chat.some((m) => m.id === message.data.message.id)) return state
      return { ...state, chat: [...state.chat, message.data.message].slice(-CHAT_LIMIT) }
    case 'chat_deleted':
      return { ...state, chat: state.chat.filter((m) => m.id !== message.data.message_id) }
    case 'chat_muted':
    case 'chat_unmuted': {
      const muted = message.type === 'chat_muted'
      const id = message.data.user_id
      const others = state.mutedUserIds.filter((u) => u !== id)
      return {
        ...state,
        mutedUserIds: muted ? [...others, id] : others,
        me: state.me && state.me.user_id === id ? { ...state.me, muted } : state.me,
      }
    }
    case 'bid_eligibility':
      return { ...state, eligibility: message.data }
    default:
      return state // ack, pong, error: handled by the command's promise
  }
}

export function auctionSocketReducer(state: AuctionSocketState, action: SocketAction): AuctionSocketState {
  switch (action.kind) {
    case 'reset':
      return initialSocketState
    case 'status':
      return { ...state, status: action.status }
    case 'fatal':
      return { ...state, status: 'closed', fatal: action.reason }
    case 'message':
      return withLog(applyMessage(state, action.message, action.receivedAt), action.message, action.receivedAt)
  }
}

/** Milliseconds left on the server's clock, as of `now` (local time). */
export function remainingMs(timer: TimerState | null, clockOffsetMs: number, now: number): number | null {
  if (!timer || !timer.active) return null
  if (!timer.running || timer.ends_at_ms === null) return timer.remaining_ms
  return Math.max(0, timer.ends_at_ms - (now + clockOffsetMs))
}
