import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import type { LiveState } from '../../api/realtime'
import type { ConnectionStatus } from '../../hooks/auctionSocketState'
import type { LiveAuction } from '../../hooks/useLiveAuction'
import { SKINS, type SkinName } from './skins'

/** Waits for the first state_sync, and shows why the screen can't load if the server refused. */
export function LiveGate({
  socket,
  skin,
  backTo,
  children,
}: {
  socket: Pick<LiveAuction, 'live' | 'fatal'>
  skin: SkinName
  backTo: string
  children: (live: LiveState) => ReactNode
}) {
  const s = SKINS[skin]
  if (socket.fatal) {
    return (
      <div className={`${s.panel} mx-auto max-w-md p-6 text-center`}>
        <p role="alert" className={`font-semibold ${s.heading}`}>
          {socket.fatal}
        </p>
        <Link to={backTo} className={`mt-4 inline-block rounded-lg px-4 py-2 font-semibold ${s.button}`}>
          Pick another auction
        </Link>
      </div>
    )
  }
  if (!socket.live) return <p className={`py-16 text-center ${s.muted}`}>Joining the auction…</p>
  return <>{children(socket.live)}</>
}

const DOT: Record<ConnectionStatus, string> = {
  open: 'bg-emerald-400',
  connecting: 'bg-amber-400',
  reconnecting: 'bg-amber-400 animate-pulse',
  closed: 'bg-red-500',
}

const WORD: Record<ConnectionStatus, string> = {
  open: 'Connected',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  closed: 'Offline',
}

/** A small "Live / Reconnecting" pill. */
export function ConnectionPill({ status, className = '' }: { status: ConnectionStatus; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${className}`} role="status">
      <span className={`h-2 w-2 rounded-full ${DOT[status]}`} aria-hidden />
      {WORD[status]}
    </span>
  )
}
