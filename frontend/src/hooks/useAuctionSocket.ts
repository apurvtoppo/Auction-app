import { useCallback, useEffect, useReducer, useRef } from 'react'

import { tokenStore } from '../api/client'
import {
  auctionSocketUrl,
  CLOSE_CODES,
  type AuthCommand,
  type Command,
  type ServerMessage,
} from '../api/realtime'
import { auctionSocketReducer, initialSocketState, type AuctionSocketState } from './auctionSocketState'

/** Waits between reconnect attempts. The last one repeats. */
export const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 10000]
export const PING_INTERVAL_MS = 25_000
export const COMMAND_TIMEOUT_MS = 10_000

export class SocketCommandError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

interface Pending {
  resolve: () => void
  reject: (error: SocketCommandError) => void
  timer: ReturnType<typeof setTimeout>
}

export interface AuctionSocket extends AuctionSocketState {
  /** Send a command. Resolves on the server's ack; rejects with the server's reason. */
  send: (command: Command) => Promise<void>
}

/**
 * Live connection to one auction's room. The server owns all state: this hook only shows
 * what the server sends, and forwards commands. It reconnects by itself, and every
 * (re)connect starts with a full `state_sync`.
 */
export function useAuctionSocket(auctionId: number | null): AuctionSocket {
  const [state, dispatch] = useReducer(auctionSocketReducer, initialSocketState)
  const socketRef = useRef<WebSocket | null>(null)
  const pendingRef = useRef(new Map<string, Pending>())
  const refSeq = useRef(0)

  useEffect(() => {
    dispatch({ kind: 'reset' })
    if (auctionId === null) return
    const pending = pendingRef.current
    let attempt = 0
    let stopped = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let pingTimer: ReturnType<typeof setInterval> | undefined

    const failPending = (reason: string) => {
      for (const p of pending.values()) {
        clearTimeout(p.timer)
        p.reject(new SocketCommandError(0, reason))
      }
      pending.clear()
    }

    const connect = () => {
      clearTimeout(retryTimer)
      const token = tokenStore.get()
      if (!token) {
        dispatch({ kind: 'fatal', reason: 'Please log in.' })
        return
      }
      dispatch({ kind: 'status', status: attempt === 0 ? 'connecting' : 'reconnecting' })
      const ws = new WebSocket(auctionSocketUrl(auctionId, window.location))
      socketRef.current = ws

      ws.onopen = () => {
        const auth: AuthCommand = { type: 'auth', token }
        ws.send(JSON.stringify(auth))
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }))
        }, PING_INTERVAL_MS)
      }

      ws.onmessage = (event: MessageEvent<string>) => {
        let message: ServerMessage
        try {
          message = JSON.parse(event.data) as ServerMessage
        } catch {
          return
        }
        if (message.type === 'state_sync') attempt = 0
        if (message.type === 'ack' || message.type === 'error' || message.type === 'pong') {
          const p = message.ref ? pending.get(message.ref) : undefined
          if (p && message.ref) {
            pending.delete(message.ref)
            clearTimeout(p.timer)
            if (message.type === 'error') p.reject(new SocketCommandError(message.status, message.detail))
            else p.resolve()
          }
        }
        dispatch({ kind: 'message', message, receivedAt: Date.now() })
      }

      ws.onclose = (event: CloseEvent) => {
        clearInterval(pingTimer)
        if (socketRef.current === ws) socketRef.current = null
        failPending('Connection lost. Please try again.')
        if (stopped) return
        if (event.code === CLOSE_CODES.unauthorised) {
          dispatch({ kind: 'fatal', reason: 'Your login has expired. Please log in again.' })
          return
        }
        if (event.code === CLOSE_CODES.notFound) {
          dispatch({ kind: 'fatal', reason: event.reason || 'Auction not found.' })
          return
        }
        const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)]
        attempt += 1
        dispatch({ kind: 'status', status: 'reconnecting' })
        retryTimer = setTimeout(connect, delay)
      }
    }

    // Coming back online or to the tab: reconnect now instead of waiting out the backoff.
    const reconnectNow = () => {
      if (stopped || socketRef.current || document.visibilityState === 'hidden') return
      connect()
    }

    connect()
    window.addEventListener('online', reconnectNow)
    document.addEventListener('visibilitychange', reconnectNow)
    return () => {
      stopped = true
      clearTimeout(retryTimer)
      clearInterval(pingTimer)
      window.removeEventListener('online', reconnectNow)
      document.removeEventListener('visibilitychange', reconnectNow)
      failPending('Connection closed.')
      const ws = socketRef.current
      socketRef.current = null
      if (ws?.readyState === WebSocket.CONNECTING) {
        // Closing a socket that is still connecting logs a browser warning (React's dev
        // double-mount does this on every page), so close it as soon as it opens instead.
        ws.onmessage = null
        ws.onopen = () => ws.close(1000)
      } else {
        ws?.close(1000)
      }
    }
  }, [auctionId])

  const send = useCallback((command: Command): Promise<void> => {
    const ws = socketRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new SocketCommandError(0, 'Not connected. Reconnecting…'))
    }
    refSeq.current += 1
    const ref = `c${refSeq.current}`
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRef.current.delete(ref)
        reject(new SocketCommandError(0, 'No answer from the server. Please try again.'))
      }, COMMAND_TIMEOUT_MS)
      pendingRef.current.set(ref, { resolve, reject, timer })
      ws.send(JSON.stringify({ ...command, ref }))
    })
  }, [])

  return { ...state, send }
}
