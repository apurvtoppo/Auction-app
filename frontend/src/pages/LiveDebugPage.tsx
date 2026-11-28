import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { CONTROL_ACTIONS, type Command, type ControlAction } from '../api/realtime'
import { RoleShell } from '../components/RoleShell'
import { remainingMs } from '../hooks/auctionSocketState'
import { useAuctionSocket } from '../hooks/useAuctionSocket'
import { card, dangerButton, inputClass, primaryButton, secondaryButton } from './admin/ui'

const ACTION_LABELS: Record<ControlAction, string> = {
  start_auction: 'Start auction',
  show_player: 'Show player',
  start_bid: 'Start bid',
  going: 'Going',
  sell: 'Sell player',
  mark_unsold: 'Unsold',
  undo_last_bid: 'Undo bid',
  pause: 'Pause',
  resume: 'Resume',
  open_unsold_round: 'Unsold round',
  end_auction: 'End auction',
}

const STATUS_STYLES = {
  open: 'bg-emerald-100 text-emerald-800',
  connecting: 'bg-amber-100 text-amber-800',
  reconnecting: 'bg-amber-100 text-amber-800',
  closed: 'bg-red-100 text-red-800',
} as const

/** Shows the time left on the server's clock, redrawn a few times a second. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [active])
  return now
}

/**
 * A plain debug view of one auction's live socket: connection, state, chat and every event.
 * The real role screens come in the next build step.
 */
export function LiveDebugPage() {
  const params = useParams()
  const navigate = useNavigate()
  const parsed = Number(params.auctionId)
  const auctionId = Number.isInteger(parsed) && parsed > 0 ? parsed : null
  const socket = useAuctionSocket(auctionId)
  const [pickId, setPickId] = useState(params.auctionId ?? '')
  const [chatText, setChatText] = useState('')
  const [lastError, setLastError] = useState<string | null>(null)
  const [showTicks, setShowTicks] = useState(false)

  const live = socket.live
  const roles = socket.me?.roles ?? []
  const canControl = roles.includes('admin') || roles.includes('auctioneer')
  const isBidder = roles.includes('bidder')
  const isAdmin = roles.includes('admin')
  const now = useNow(Boolean(socket.timer?.running))
  const left = remainingMs(socket.timer, socket.clockOffsetMs, now)

  const run = (command: Command) => {
    setLastError(null)
    socket.send(command).catch((err: Error) => setLastError(err.message))
  }

  const openAuction = (e: FormEvent) => {
    e.preventDefault()
    if (pickId.trim()) navigate(`/live-debug/${pickId.trim()}`)
  }

  const sendChat = (e: FormEvent) => {
    e.preventDefault()
    if (!chatText.trim()) return
    setLastError(null)
    socket
      .send({ type: 'chat_send', text: chatText })
      .then(() => setChatText(''))
      .catch((err: Error) => setLastError(err.message))
  }

  const facts: [string, string | number, string?][] = live
    ? [
        ['Status', live.status, 'live-status'],
        ['Phase', live.phase, 'live-phase'],
        ['Round', live.round],
        ['Player', live.player?.name ?? '—'],
        ['High bid', live.high_bid ? `${live.high_bid.amount} (${live.high_bid.team_name})` : '—'],
        ['Next bid', live.next_amount ?? '—'],
        ['Timer', left === null ? 'off' : `${Math.ceil(left / 1000)} s${socket.timer?.running ? '' : ' (stopped)'}`],
        ['Players left', live.players_left],
        ['Unsold pool', live.unsold_pool.length],
      ]
    : []
  const log = showTicks ? socket.log : socket.log.filter((e) => e.type !== 'timer_tick')

  return (
    <RoleShell title="Live debug" className="bg-slate-100 text-slate-900" barClassName="bg-white border-b border-slate-200">
      <div className="mx-auto grid max-w-6xl gap-4">
        <section className={`${card} flex flex-wrap items-end gap-3`}>
          <form onSubmit={openAuction} className="flex items-end gap-2">
            <label className="text-sm font-medium text-slate-700">
              Auction id
              <input
                className={`${inputClass} mt-1 w-28`}
                inputMode="numeric"
                value={pickId}
                onChange={(e) => setPickId(e.target.value.replace(/\D/g, ''))}
              />
            </label>
            <button type="submit" className={secondaryButton}>Open</button>
          </form>
          {auctionId !== null && (
            <span role="status" className={`rounded-full px-3 py-1 text-sm font-semibold ${STATUS_STYLES[socket.status]}`}>
              {socket.status}
            </span>
          )}
          {socket.fatal && <p className="text-sm text-red-700">{socket.fatal}</p>}
          {lastError && <p role="alert" className="text-sm text-red-700">{lastError}</p>}
        </section>

        {auctionId === null && <p className="text-slate-600">Enter an auction id to connect.</p>}

        {live && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="grid gap-4">
              <section className={card} aria-label="Live state">
                <h2 className="font-display text-xl font-extrabold">{live.name}</h2>
                <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                  {facts.map(([label, value, testId]) => (
                    <div key={label}>
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="font-medium" data-testid={testId}>{value}</dd>
                    </div>
                  ))}
                </dl>
                <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-3">
                  {live.teams.map((t) => (
                    <li key={t.id} className="rounded-lg bg-slate-50 px-3 py-2">
                      <span className="font-semibold">{t.name}</span> · {t.points_left} pts · {t.players.length} players
                    </li>
                  ))}
                </ul>
              </section>

              {canControl && (
                <section className={card} aria-label="Controls">
                  <h3 className="font-semibold">Controls</h3>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {Object.values(CONTROL_ACTIONS).map((action) => (
                      <button key={action} type="button" className={secondaryButton} onClick={() => run({ type: 'action', action })}>
                        {ACTION_LABELS[action]}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {isBidder && (
                <section className={card} aria-label="Bid">
                  <button
                    type="button"
                    className={primaryButton}
                    disabled={!socket.eligibility?.can_bid || socket.eligibility.next_amount === null}
                    onClick={() => {
                      const amount = socket.eligibility?.next_amount
                      if (amount != null) run({ type: 'bid', amount })
                    }}
                  >
                    Bid {socket.eligibility?.next_amount ?? ''}
                  </button>
                  {socket.eligibility && !socket.eligibility.can_bid && (
                    <p className="mt-2 text-sm text-slate-600">{socket.eligibility.reason}</p>
                  )}
                  {socket.eligibility?.points_left != null && (
                    <p className="mt-1 text-sm text-slate-600">
                      Points left {socket.eligibility.points_left} · max bid {socket.eligibility.max_bid ?? '—'}
                    </p>
                  )}
                </section>
              )}

              <section className={card} aria-label="Event log">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Events</h3>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={showTicks} onChange={(e) => setShowTicks(e.target.checked)} />
                    Show timer ticks
                  </label>
                </div>
                <ol className="mt-3 max-h-96 space-y-1 overflow-y-auto font-mono text-xs">
                  {log.map((e) => (
                    <li key={e.seq} className="flex gap-3 border-b border-slate-100 py-1">
                      <span className="text-slate-400">{new Date(e.at).toLocaleTimeString()}</span>
                      <span className="font-semibold">{e.type}</span>
                      <span className="min-w-0 break-words text-slate-600">{e.summary}</span>
                    </li>
                  ))}
                </ol>
              </section>
            </div>

            <aside className={`${card} flex flex-col`} aria-label="Chat">
              <h3 className="font-semibold">Chat</h3>
              <ul className="mt-3 max-h-[28rem] flex-1 space-y-2 overflow-y-auto text-sm">
                {socket.chat.map((m) => {
                  const muted = socket.mutedUserIds.includes(m.user_id)
                  return (
                    <li key={m.id} className="rounded-lg bg-slate-50 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{m.author_name}</span>
                        {isAdmin && (
                          <span className="flex gap-1">
                            <button type="button" className={`${dangerButton} px-2 py-0.5 text-xs`} onClick={() => run({ type: 'chat_delete', message_id: m.id })}>
                              Delete
                            </button>
                            {m.user_id !== socket.me?.user_id && (
                              <button
                                type="button"
                                className={`${secondaryButton} px-2 py-0.5 text-xs`}
                                onClick={() => run({ type: muted ? 'chat_unmute' : 'chat_mute', user_id: m.user_id })}
                              >
                                {muted ? 'Unmute' : 'Mute'}
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                      {/* Rendered as text: React escapes it, so uploaded or typed HTML never runs. */}
                      <p className="mt-1 whitespace-pre-wrap break-words">{m.text}</p>
                    </li>
                  )
                })}
              </ul>
              {socket.me?.muted ? (
                <p className="mt-3 text-sm text-slate-600">The admin has muted you in this chat.</p>
              ) : (
                <form onSubmit={sendChat} className="mt-3 flex gap-2">
                  <input
                    aria-label="Chat message"
                    className={inputClass}
                    maxLength={300}
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                  />
                  <button type="submit" className={primaryButton} disabled={socket.status !== 'open'}>Send</button>
                </form>
              )}
            </aside>
          </div>
        )}
      </div>
    </RoleShell>
  )
}
