import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { errorText } from '../../../api/errors'
import { setBots } from '../../../api/live'

import { CONTROL_ACTIONS, type LiveState } from '../../../api/realtime'
import { AuctionLobby } from '../../../components/live/AuctionLobby'
import { BidFeed } from '../../../components/live/BidFeed'
import { BiddingSettingsForm } from '../../../components/live/BiddingSettingsForm'
import { PlayerOrderCard } from '../../../components/live/PlayerOrderCard'
import { ChatPanel } from '../../../components/live/ChatPanel'
import { ClockBar, GoingCallBanner } from '../../../components/live/GoingCall'
import { LiveTicker } from '../../../components/live/LiveTicker'
import { canEnd, canPickUnsold, canShowNext, stageControls } from '../../../components/live/controls'
import { ConnectionPill, LiveGate } from '../../../components/live/LiveGate'
import { PlayerFacts } from '../../../components/live/PlayerFacts'
import { PlayerPhoto } from '../../../components/live/PlayerPhoto'
import { TeamBadge } from '../../../components/live/TeamPanel'
import {
  parseAuctionId,
  phaseInfo,
  points,
  useAuctionClock,
  useLiveAuction,
  type LiveAuction,
  type PhaseTone,
} from '../../../hooks/useLiveAuction'
import { StatusBadge } from '../StatusBadge'
import { card, dangerButton, primaryButton, secondaryButton } from '../ui'

/** /admin/live: pick the auction to monitor. */
export function AdminLiveLobby() {
  return <AuctionLobby basePath="/admin/live" skin="panel" intro="Watch an auction live, step in on any control, and moderate the chat." />
}

/** /admin/live/:auctionId: a dense control-room view. The admin can do everything the auctioneer can. */
export function AdminLivePage() {
  const auctionId = parseAuctionId(useParams().auctionId)
  const socket = useLiveAuction(auctionId)
  return (
    <LiveGate socket={socket} skin="panel" backTo="/admin/live">
      {(live) => <Monitor live={live} socket={socket} />}
    </LiveGate>
  )
}

const TONE: Record<PhaseTone, string> = {
  waiting: 'bg-slate-100 text-slate-700',
  showing: 'bg-sky-100 text-sky-800',
  open: 'bg-emerald-100 text-emerald-800',
  going: 'bg-amber-100 text-amber-900',
  closed: 'bg-rose-100 text-rose-800',
  paused: 'bg-slate-200 text-slate-800',
  done: 'bg-slate-200 text-slate-800',
}

function Monitor({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const clock = useAuctionClock(live, socket)
  const seconds = clock.seconds
  const phase = phaseInfo(live, clock.call)
  const sold = live.teams.reduce((n, t) => n + t.players.filter((p) => !p.is_captain).length, 0)

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-2xl font-extrabold">{live.name}</h2>
        <StatusBadge status={live.status} />
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${TONE[phase.tone]}`} role="status">
          {phase.label}
        </span>
        <ConnectionPill status={socket.status} className="text-slate-600" />
        <Link to={`/admin/results/${live.auction_id}`} className="ml-auto text-sm font-semibold text-indigo-700 hover:underline">
          {live.status === 'completed' ? 'See the results →' : 'Results so far →'}
        </Link>
      </header>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Sold" value={String(sold)} />
        <Stat label="Unsold pool" value={String(live.unsold_pool.length)} />
        <Stat label={live.round === 'unsold' ? 'Round' : 'Still to come'} value={live.round === 'unsold' ? 'Unsold' : String(live.players_left)} />
        <Stat label="Increment · timer" value={`+${live.increment} · ${live.timer_seconds}s`} />
      </dl>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <GoingCallBanner live={live} clock={clock} size="md" />
          <section aria-label="Player on stage" className={card}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                {live.player && <PlayerPhoto player={live.player} className="h-16 w-16 rounded-xl" />}
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">On stage</p>
                  <h3 className="mt-1 truncate font-display text-3xl font-extrabold">{live.player?.name ?? 'Nobody'}</h3>
                </div>
              </div>
              {live.player && (
                <div className="text-right">
                  <p className="text-xs uppercase tracking-wider text-slate-500">{live.high_bid ? `High bid · ${live.high_bid.team_name}` : 'Opening bid'}</p>
                  <p className="font-display text-3xl font-extrabold tabular-nums text-indigo-700">
                    {points(live.high_bid?.amount ?? live.player.base_points)}
                  </p>
                  {seconds !== null && <p className="text-sm font-semibold tabular-nums text-slate-700">{seconds}s left</p>}
                  <ClockBar clock={clock} className="mt-1 w-40" trackClass="bg-slate-100" />
                </div>
              )}
            </div>
            {live.player && (
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                <PlayerFacts
                  player={live.player}
                  chipClass="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-medium text-slate-800"
                  labelClass="text-xs text-slate-500"
                  valueClass="text-sm font-semibold text-slate-900"
                  columns="grid-cols-2"
                  skin="panel"
                />
                <BidFeed bids={live.bids} teams={live.teams} rowClass="bg-slate-50 text-slate-900 text-sm" mutedClass="text-sm text-slate-500" limit={6} />
              </div>
            )}
          </section>

          <AdminControls live={live} socket={socket} />
          <BotsCard live={live} />
          <BiddingSettingsForm
            key={`${live.increment}-${live.timer_seconds}`}
            live={live}
            skin="panel"
          />
          {live.round === 'first' && live.status !== 'completed' && (
            <PlayerOrderCard auctionId={live.auction_id} skin="panel" refreshKey={`${live.players_left}-${live.player?.id ?? 0}`} />
          )}
        </div>
        <div className="min-w-0 space-y-5">
          <LiveTicker items={live.ticker} skin="panel" />
          <ChatPanel socket={socket} skin="panel" heightClass="h-80 lg:h-[24rem]" />
        </div>
      </div>

      <TeamsTable live={live} />
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3 shadow-sm">
      <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-1 font-display text-xl font-extrabold tabular-nums text-slate-900">{value}</dd>
    </div>
  )
}

/** The auctioneer's controls, in the admin's compact style. */
function AdminControls({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const [confirmEnd, setConfirmEnd] = useState(false)
  const busy = socket.busy !== null || socket.status !== 'open'
  const paused = live.status === 'paused'
  const act = (key: string, action: (typeof CONTROL_ACTIONS)[keyof typeof CONTROL_ACTIONS], playerId?: number) =>
    void socket.run(key, { type: 'action', action, player_id: playerId })

  return (
    <section aria-label="Auction controls" className={`${card} space-y-4`}>
      <h3 className="font-display text-lg font-extrabold">Controls</h3>
      {socket.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {socket.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {live.status === 'draft' && (
          <button type="button" className={primaryButton} disabled={busy} onClick={() => act('start', CONTROL_ACTIONS.startAuction)}>
            Start auction
          </button>
        )}
        {canShowNext(live) && (
          <button type="button" className={primaryButton} disabled={busy} onClick={() => act('show', CONTROL_ACTIONS.showPlayer)}>
            Show next player
          </button>
        )}
        {live.can_open_unsold_round && (
          <button type="button" className={primaryButton} disabled={busy} onClick={() => act('round', CONTROL_ACTIONS.unsoldRound)}>
            Open unsold round
          </button>
        )}
        {stageControls(live).map((c) => (
          <button
            key={c.action}
            type="button"
            title={c.hint ?? undefined}
            className={c.enabled ? primaryButton : secondaryButton}
            disabled={!c.enabled || busy}
            onClick={() => act(c.action, c.action)}
          >
            {c.label}
          </button>
        ))}
        {(live.status === 'live' || paused) && (
          <button type="button" className={secondaryButton} disabled={busy} onClick={() => act('pause', paused ? CONTROL_ACTIONS.resume : CONTROL_ACTIONS.pause)}>
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
        {canEnd(live) &&
          (confirmEnd ? (
            <>
              <button type="button" className={dangerButton} disabled={busy} onClick={() => (act('end', CONTROL_ACTIONS.endAuction), setConfirmEnd(false))}>
                Yes, end the auction
              </button>
              <button type="button" className={secondaryButton} onClick={() => setConfirmEnd(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className={dangerButton} onClick={() => setConfirmEnd(true)}>
              End auction
            </button>
          ))}
      </div>
      {canPickUnsold(live) && (
        <div>
          <p className="text-sm font-medium text-slate-700">Unsold round: pick who comes back</p>
          {live.unsold_pool.length === 0 ? (
            <p className="mt-1 text-sm text-slate-500">The unsold pool is empty.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {live.unsold_pool.map((p) => (
                <li key={p.id}>
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => act(`pick-${p.id}`, CONTROL_ACTIONS.showPlayer, p.id)}>
                    {p.name} · {points(p.base_points)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

/** "Simulate bidders" (SPEC.md section 8): bots bid for teams whose owner isn't connected. */
function BotsCard({ live }: { live: LiveState }) {
  const toggle = useMutation({ mutationFn: (enabled: boolean) => setBots(live.auction_id, enabled) })
  const on = live.bots.enabled
  const botTeams = live.teams.filter((t) => live.bots.team_ids.includes(t.id))
  const ended = live.status === 'completed'
  return (
    <section aria-label="Simulate bidders" className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-extrabold">Simulate bidders</h3>
          <p className="text-sm text-slate-600">
            Bots bid for teams with no connected owner, within points, squad and tier limits. They never press Going or Sell.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          className={on ? secondaryButton : primaryButton}
          disabled={toggle.isPending || (ended && !on)}
          onClick={() => toggle.mutate(!on)}
        >
          {on ? 'Stop bots' : 'Start bots'}
        </button>
      </div>
      {on && (
        <p className="text-sm text-slate-700" role="status">
          {botTeams.length === 0
            ? 'Every team’s owner is connected, so the bots are waiting.'
            : `Bots are playing ${botTeams.map((t) => t.name).join(', ')}.`}
        </p>
      )}
      {toggle.isError && <p className="text-sm font-medium text-red-700">{errorText(toggle.error)}</p>}
    </section>
  )
}

/** Every team's points and squad with the price paid, in one table. */
function TeamsTable({ live }: { live: LiveState }) {
  return (
    <section aria-label="Teams" className={card}>
      <h3 className="font-display text-lg font-extrabold">Teams</h3>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Team</th>
              <th className="py-2 pr-3 font-medium">Owner</th>
              <th className="py-2 pr-3 text-right font-medium">Points left</th>
              <th className="py-2 pr-3 text-right font-medium">Players</th>
              <th className="py-2 font-medium">Squad (price paid)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {live.teams.map((t) => (
              <tr key={t.id} className={live.high_bid?.team_id === t.id ? 'bg-indigo-50/60' : ''}>
                <td className="py-2 pr-3">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <TeamBadge team={t} /> {t.name}
                  </span>
                </td>
                <td className="py-2 pr-3 text-slate-700">{t.owner_name ?? '—'}</td>
                <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                  {points(t.points_left)} <span className="font-normal text-slate-500">/ {points(t.points_budget)}</span>
                </td>
                <td className={`py-2 pr-3 text-right tabular-nums ${t.players.length < live.min_players ? 'text-amber-700' : ''}`}>
                  {t.players.length}/{live.max_players}
                </td>
                <td className="py-2 text-slate-700">
                  {t.players.length === 0
                    ? '—'
                    : t.players.map((p) => `${p.is_captain ? '© ' : ''}${p.name} (${p.is_captain ? 'captain' : points(p.points)})`).join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
