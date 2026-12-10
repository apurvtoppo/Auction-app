import type { ReactNode } from 'react'

import type { LiveState } from '../../../api/realtime'
import type { Team } from '../../../api/setup'
import { ChatPanel } from '../../../components/live/ChatPanel'
import { ClockBar, GoingCallBanner } from '../../../components/live/GoingCall'
import { ConnectionPill } from '../../../components/live/LiveGate'
import { LiveTicker } from '../../../components/live/LiveTicker'
import { PlayerFacts } from '../../../components/live/PlayerFacts'
import { PlayerPhoto } from '../../../components/live/PlayerPhoto'
import { SoundToggle } from '../../../components/live/SoundToggle'
import type { SoundState } from '../../../hooks/useAuctionSounds'
import { phaseInfo, points, type Clock, type LiveAuction, type Outcome, type PhaseTone } from '../../../hooks/useLiveAuction'
import { BidDock } from './BidDock'
import { BidWarChart, BudgetPlanner, CARD, LeagueStrip, RivalsBoard, ScoutNotes, UpcomingWatchlist } from './Panels'
import { SquadViewer } from '../../../components/squad/Squads'
import { useAwayAlerts } from './useAwayAlerts'
import { useWatchlist } from './useWatchlist'

const TONE: Record<PhaseTone, string> = {
  waiting: 'bg-emerald-100 text-emerald-900',
  showing: 'bg-sky-100 text-sky-900',
  open: 'bg-emerald-600 text-white',
  going: 'bg-amber-300 text-amber-950',
  closed: 'bg-rose-600 text-white',
  paused: 'bg-slate-200 text-slate-900',
  done: 'bg-slate-200 text-slate-900',
}

/**
 * The bidder's PC screen (SPEC.md section 6.1): a league table strip on top, then three
 * columns. Left: your team, budget planner, squad on a pitch and scout notes. Centre: the
 * player, bidding war chart, rivals, live ticker and chat. Right: the pinned bid dock and the
 * watchlist. Phones keep the one-column screen.
 */
export function BidderDesk({
  live,
  socket,
  team,
  clock,
  outbid,
  outcome,
  sound,
  teamCard,
}: {
  live: LiveState
  socket: LiveAuction
  team: Team
  clock: Clock
  outbid: boolean
  outcome: Outcome | null
  sound: SoundState
  teamCard: ReactNode
}) {
  const phase = phaseInfo(live, clock.call)
  const { starred, toggle } = useWatchlist(live.auction_id)
  const alerts = useAwayAlerts(live, outbid, starred)
  const player = live.player

  return (
    <div className="mx-auto max-w-[1800px] space-y-4">
      <LeagueStrip live={live} myTeamId={team.id} />
      <div className="grid items-start gap-4 xl:grid-cols-[21rem_minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          {teamCard}
          <BudgetPlanner live={live} team={team} eligibility={socket.eligibility} />
          <SquadViewer live={live} myTeam={team} />
          <ScoutNotes live={live} team={team} eligibility={socket.eligibility} />
        </div>

        <div className="min-w-0 space-y-4">
          <GoingCallBanner live={live} clock={clock} size="md" />
          <section aria-label="Player on stage" className={`${CARD} p-6`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`rounded-full px-3 py-1 text-sm font-bold ${TONE[phase.tone]}`} role="status">
                {phase.label}
              </span>
              <span className="flex items-center gap-2">
                <SoundToggle sound={sound} className="text-emerald-900" />
                <ConnectionPill status={socket.status} className="text-emerald-900" />
              </span>
            </div>
            {player ? (
              <>
                <div className="mt-4 flex items-start gap-6">
                  <PlayerPhoto player={player} className="h-40 w-40 rounded-2xl ring-2 ring-emerald-200" />
                  {!player.photo_url && (
                    <span aria-hidden className="grid h-40 w-40 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-emerald-800 to-emerald-950 font-display text-6xl font-extrabold text-white">
                      {player.name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w.charAt(0).toUpperCase())
                        .join('')}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-[0.25em] text-emerald-700">#{player.position} on the list</p>
                    <h2 className="mt-1 break-words font-display text-5xl font-extrabold leading-none text-emerald-950">{player.name}</h2>
                    <div className="mt-4">
                      <PlayerFacts
                        player={player}
                        chipClass="rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-900"
                        labelClass="text-xs uppercase tracking-wide text-emerald-700"
                        valueClass="font-semibold text-emerald-950"
                        skin="bidder"
                        detailsClass="rounded-full border border-emerald-300 px-3 py-1 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                      />
                    </div>
                  </div>
                </div>
                <div className="mt-5 flex items-end justify-between gap-4 rounded-2xl bg-emerald-950 px-5 py-4 text-white">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wide text-emerald-200">{live.high_bid ? 'Current bid' : 'Opening bid'}</p>
                    <p className="font-display text-5xl font-extrabold tabular-nums">{points(live.high_bid?.amount ?? player.base_points)}</p>
                    <p className="truncate text-emerald-100">{live.high_bid ? (live.high_bid.team_id === team.id ? 'You are the highest bidder' : live.high_bid.team_name) : 'No bids yet'}</p>
                  </div>
                  {clock.seconds !== null && (
                    <p className={`font-display text-6xl font-extrabold tabular-nums ${clock.seconds <= 6 ? 'text-rose-300' : ''}`}>{clock.seconds}s</p>
                  )}
                </div>
                <ClockBar clock={clock} className="mt-2" trackClass="bg-emerald-100" />
              </>
            ) : (
              <p className="mt-6 font-display text-3xl font-extrabold text-emerald-950">
                {outcome?.kind === 'sold'
                  ? `${outcome.team.id === team.id ? 'You bought' : 'SOLD:'} ${outcome.player.name}${outcome.team.id === team.id ? '' : ` to ${outcome.team.name}`} for ${points(outcome.points)}`
                  : outcome?.kind === 'unsold'
                    ? `${outcome.player.name} went unsold`
                    : live.status === 'completed'
                      ? 'The auction is over. Thanks for playing!'
                      : 'Waiting for the auctioneer to show the next player.'}
              </p>
            )}
          </section>
          <BidWarChart live={live} myTeamId={team.id} />
          <RivalsBoard live={live} myTeamId={team.id} />
          <LiveTicker items={live.ticker} skin="bidder" />
          <ChatPanel socket={socket} skin="bidder" heightClass="h-56" />
        </div>

        <aside className="space-y-4 xl:sticky xl:top-4">
          <BidDock live={live} socket={socket} team={team} clock={clock} outbid={outbid} />
          <div className="space-y-3 rounded-2xl bg-emerald-950 p-4 text-white shadow-lg">
            <UpcomingWatchlist live={live} starred={starred} toggle={toggle} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={alerts.enabled} onChange={(e) => void alerts.setEnabled(e.target.checked)} />
              <span>
                <b>Alerts when I'm in another tab</b>
                <span className="block text-xs text-emerald-200">
                  The tab flashes{alerts.supported ? ' and a desktop pop-up appears' : ''} when you're outbid or a starred player comes up.
                </span>
              </span>
            </label>
          </div>
        </aside>
      </div>
    </div>
  )
}
