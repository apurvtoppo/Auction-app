import { useParams } from 'react-router-dom'

import type { LiveState } from '../../api/realtime'
import { RoleShell } from '../../components/RoleShell'
import { PlayersButton } from '../../components/players/PlayersDrawer'
import { SquadsButton } from '../../components/squad/Squads'
import { SoundToggle } from '../../components/live/SoundToggle'
import { useAuctionSounds } from '../../hooks/useAuctionSounds'
import { themeOf, themeStyle } from '../../themes/themes'
import { AuctionLobby } from '../../components/live/AuctionLobby'
import { ChatPanel } from '../../components/live/ChatPanel'
import { ClockBar, GoingCallBanner } from '../../components/live/GoingCall'
import { LiveTicker } from '../../components/live/LiveTicker'
import { ConnectionPill, LiveGate } from '../../components/live/LiveGate'
import { PlayerFacts } from '../../components/live/PlayerFacts'
import { PlayerPhoto } from '../../components/live/PlayerPhoto'
import { TeamBadge, TeamPanel } from '../../components/live/TeamPanel'
import {
  parseAuctionId,
  phaseInfo,
  points,
  useAuctionClock,
  useLastOutcome,
  useLiveAuction,
  type LiveAuction,
  type PhaseTone,
} from '../../hooks/useLiveAuction'

const SHELL = {
  className: 'bg-gradient-to-b from-indigo-950 via-indigo-950 to-violet-950 text-indigo-50',
  barClassName: 'bg-indigo-950/80 border-b border-white/10',
}

/** /spectator: pick an auction to watch. */
export function SpectatorLobby() {
  return (
    <RoleShell title="Live auction" {...SHELL} backdrop={0.3}>
      <AuctionLobby basePath="/spectator" skin="broadcast" intro="Choose an auction to watch. You can chat too." />
    </RoleShell>
  )
}

/** /spectator/:auctionId: read-only broadcast display plus chat (SPEC.md section 6). */
export function SpectatorDisplay() {
  const auctionId = parseAuctionId(useParams().auctionId)
  const socket = useLiveAuction(auctionId)
  const theme = socket.live?.theme
  return (
    <RoleShell
      title="Live auction"
      {...SHELL}
      backdrop={0.3}
      style={themeStyle(theme, 'broadcast')}
      theme={themeOf(theme).id}
      actions={
        <>
          <SquadsButton live={socket.live} skin="broadcast" />
          <PlayersButton auctionId={auctionId} skin="broadcast" />
        </>
      }
    >
      <LiveGate socket={socket} skin="broadcast" backTo="/spectator">
        {(live) => <Broadcast live={live} socket={socket} />}
      </LiveGate>
    </RoleShell>
  )
}

const TONE: Record<PhaseTone, string> = {
  waiting: 'bg-white/10 text-indigo-50',
  showing: 'bg-cyan-300 text-cyan-950',
  open: 'bg-lime-300 text-lime-950',
  going: 'bg-yellow-300 text-yellow-950 animate-pulse',
  closed: 'bg-fuchsia-400 text-fuchsia-950',
  paused: 'bg-white text-indigo-950',
  done: 'bg-white/20 text-white',
}

function Broadcast({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const clock = useAuctionClock(live, socket)
  const seconds = clock.seconds
  const phase = phaseInfo(live, clock.call)
  const outcome = useLastOutcome(live)
  const leader = live.high_bid ? live.teams.find((t) => t.id === live.high_bid?.team_id) : undefined
  const sold = live.teams.reduce((n, t) => n + t.players.filter((p) => !p.is_captain).length, 0)
  const sound = useAuctionSounds(live, seconds, clock.call)

  return (
    <div className="mx-auto grid max-w-[1800px] gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded bg-rose-600 px-2 py-0.5 text-xs font-black uppercase tracking-widest text-white">On air</span>
          <h2 className="font-display text-2xl font-extrabold text-white">{live.name}</h2>
          <ConnectionPill status={socket.status} className="text-indigo-200" />
          <SoundToggle sound={sound} className="text-indigo-200" />
          <span className="text-sm text-indigo-200">
            {sold} sold · {live.unsold_pool.length} unsold · {live.round === 'unsold' ? 'unsold round' : `${live.players_left} to go`}
          </span>
        </div>

        <GoingCallBanner live={live} clock={clock} />

        <section
          aria-label="Player on stage"
          className="relative overflow-hidden rounded-3xl border border-white/10 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--color-fuchsia-500)_25%,transparent),transparent_60%),linear-gradient(135deg,var(--color-indigo-950),color-mix(in_oklab,var(--color-violet-950),black_55%))] p-6 sm:p-10"
        >
          <span className={`inline-block rounded-full px-4 py-1.5 text-sm font-extrabold uppercase tracking-wide ${TONE[phase.tone]}`} role="status">
            {phase.label}
          </span>
          {live.player ? (
            <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
              <div className="min-w-0">
                <div className="flex items-center gap-6">
                  <PlayerPhoto player={live.player} className="h-28 w-28 rounded-full ring-4 ring-fuchsia-300/60 sm:h-44 sm:w-44" />
                  <h3 className="min-w-0 break-words font-display text-5xl font-extrabold leading-none text-white sm:text-7xl 2xl:text-8xl">
                    {live.player.name}
                  </h3>
                </div>
                <div className="mt-6">
                  <PlayerFacts
                    player={live.player}
                    chipClass="rounded-full bg-white/10 px-3 py-1 font-semibold text-white"
                    labelClass="text-xs uppercase tracking-wider text-indigo-300"
                    valueClass="text-lg font-semibold text-white"
                    skin="broadcast"
                    detailsClass="rounded-full border border-fuchsia-300/60 px-3 py-1 font-semibold text-fuchsia-200 hover:bg-white/10"
                  />
                </div>
              </div>
              <div className="rounded-2xl bg-black/30 p-5 lg:min-w-72 lg:text-right">
                <p className="text-sm uppercase tracking-wider text-indigo-200">{live.high_bid ? 'Leading bid' : 'Opening bid'}</p>
                <p className="font-display text-6xl font-extrabold tabular-nums text-fuchsia-200 sm:text-7xl">
                  {points(live.high_bid?.amount ?? live.player.base_points)}
                </p>
                {leader ? (
                  <p className="mt-2 flex items-center gap-2 text-xl font-bold text-white lg:justify-end">
                    <TeamBadge team={leader} /> {leader.name}
                  </p>
                ) : (
                  <p className="mt-2 text-indigo-200">Waiting for the first bid</p>
                )}
                {seconds !== null && (
                  <>
                    <p aria-label="Time left" className={`mt-3 font-display text-4xl font-extrabold tabular-nums ${seconds <= 6 ? 'text-rose-300' : 'text-white'}`}>
                      {seconds}s
                    </p>
                    <ClockBar clock={clock} className="mt-2" trackClass="bg-white/10" />
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-h-[14rem] flex-col items-center justify-center text-center">
              {outcome?.kind === 'sold' ? (
                <>
                  <p className="font-display text-6xl font-black uppercase tracking-tight text-lime-300 sm:text-8xl">Sold!</p>
                  <p className="mt-3 font-display text-3xl font-extrabold text-white">
                    {outcome.player.name} to {outcome.team.name} for {points(outcome.points)}
                  </p>
                </>
              ) : outcome?.kind === 'unsold' ? (
                <p className="font-display text-4xl font-extrabold text-indigo-100">{outcome.player.name} went unsold</p>
              ) : (
                <p className="font-display text-4xl font-extrabold text-white">
                  {live.status === 'completed' ? 'That’s a wrap!' : live.status === 'draft' ? 'Starting soon' : 'Next player coming up'}
                </p>
              )}
            </div>
          )}
        </section>

        <BidTicker live={live} />
        <TeamPanel teams={live.teams} maxPlayers={live.max_players} skin="broadcast" layout="grid" highlightTeamId={live.high_bid?.team_id} title="Leaderboard: points left" />
      </div>
      <aside className="min-w-0">
        <div className="space-y-5 xl:sticky xl:top-4">
          <LiveTicker items={live.ticker} skin="broadcast" />
          <ChatPanel socket={socket} skin="broadcast" heightClass="h-72 xl:h-[48vh]" />
        </div>
      </aside>
    </div>
  )
}

/** The bids on this player as a scrolling ticker, newest first. */
function BidTicker({ live }: { live: LiveState }) {
  const colour = new Map(live.teams.map((t) => [t.id, t.colour]))
  return (
    <section aria-label="Bid ticker" className="flex items-center gap-3 overflow-hidden rounded-2xl bg-black/30 px-4 py-3">
      <span className="shrink-0 rounded bg-fuchsia-400 px-2 py-0.5 text-xs font-black uppercase tracking-widest text-indigo-950">Bids</span>
      {live.bids.length === 0 ? (
        <span className="text-indigo-200">No bids on this player yet.</span>
      ) : (
        <ol className="flex min-w-0 gap-5 overflow-x-auto whitespace-nowrap">
          {live.bids.map((b, i) => (
            <li key={b.id} className={`flex items-center gap-2 ${i === 0 ? 'text-lg font-extrabold text-white' : 'text-indigo-200'}`}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colour.get(b.team_id) ?? '#999' }} aria-hidden />
              {b.team_name} <span className="tabular-nums">{points(b.amount)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
