import { useState } from 'react'
import { useParams } from 'react-router-dom'

import { CONTROL_ACTIONS, type LiveState } from '../../api/realtime'
import { RoleShell } from '../../components/RoleShell'
import { PlayersButton } from '../../components/players/PlayersDrawer'
import { SquadsButton } from '../../components/squad/Squads'
import { SoundToggle } from '../../components/live/SoundToggle'
import { useAuctionSounds } from '../../hooks/useAuctionSounds'
import { themeOf, themeStyle } from '../../themes/themes'
import { AuctionLobby } from '../../components/live/AuctionLobby'
import { BidFeed } from '../../components/live/BidFeed'
import { BiddingSettingsForm } from '../../components/live/BiddingSettingsForm'
import { ChatPanel } from '../../components/live/ChatPanel'
import { ClockBar, GoingCallBanner } from '../../components/live/GoingCall'
import { LiveTicker } from '../../components/live/LiveTicker'
import { PlayerOrderCard } from '../../components/live/PlayerOrderCard'
import { canEnd, canPickUnsold, canShowNext, stageControls } from '../../components/live/controls'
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

const SHELL = { className: 'bg-zinc-950 text-zinc-100', barClassName: 'bg-black/70 border-b border-amber-500/30' }

/** /auctioneer: pick an auction. */
export function AuctioneerLobby() {
  return (
    <RoleShell title="Auctioneer stage" {...SHELL} backdrop={0.3}>
      <AuctionLobby basePath="/auctioneer" skin="stage" intro="Choose the auction you are running." />
    </RoleShell>
  )
}

/** /auctioneer/:auctionId: the big-screen stage with large controls (SPEC.md section 6). */
export function AuctioneerStage() {
  const auctionId = parseAuctionId(useParams().auctionId)
  const socket = useLiveAuction(auctionId)
  const theme = socket.live?.theme
  return (
    <RoleShell
      title="Auctioneer stage"
      {...SHELL}
      backdrop={0.3}
      style={themeStyle(theme, 'stage')}
      theme={themeOf(theme).id}
      actions={
        <>
          <SquadsButton live={socket.live} skin="stage" />
          <PlayersButton auctionId={auctionId} skin="stage" />
        </>
      }
    >
      <LiveGate socket={socket} skin="stage" backTo="/auctioneer">
        {(live) => <Stage live={live} socket={socket} />}
      </LiveGate>
    </RoleShell>
  )
}

const TONE_CLASS: Record<PhaseTone, string> = {
  waiting: 'bg-zinc-800 text-zinc-200',
  showing: 'bg-sky-400 text-sky-950',
  open: 'bg-emerald-400 text-emerald-950',
  going: 'bg-amber-400 text-amber-950 animate-pulse',
  closed: 'bg-rose-500 text-white',
  paused: 'bg-zinc-200 text-zinc-900',
  done: 'bg-zinc-700 text-zinc-100',
}

function Stage({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const clock = useAuctionClock(live, socket)
  const seconds = clock.seconds
  const phase = phaseInfo(live, clock.call)
  const outcome = useLastOutcome(live)
  const highTeam = live.high_bid ? live.teams.find((t) => t.id === live.high_bid?.team_id) : undefined
  const sound = useAuctionSounds(live, seconds, clock.call)

  return (
    <div className="mx-auto grid max-w-[1800px] gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0 space-y-5">
        {/* Status strip */}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-2xl font-extrabold text-zinc-50">{live.name}</h2>
          <span className="rounded-full border border-zinc-700 px-3 py-1 text-sm text-zinc-300">
            {live.round === 'unsold' ? 'Unsold round' : `First round · ${live.players_left} to go`}
          </span>
          <ConnectionPill status={socket.status} className="text-zinc-300" />
          <SoundToggle sound={sound} className="text-zinc-300" />
          <span className={`ml-auto rounded-full px-4 py-1.5 text-base font-bold ${TONE_CLASS[phase.tone]}`} role="status">
            {phase.label}
          </span>
        </div>

        <GoingCallBanner live={live} clock={clock} />

        {/* The player on stage */}
        <section aria-label="Player on stage" className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-gradient-to-br from-zinc-900 to-black p-6 sm:p-10">
          {live.player ? (
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <p className="text-sm font-semibold uppercase tracking-[0.3em] text-amber-400">
                  #{live.player.position} on the list
                </p>
                <div className="mt-2 flex items-center gap-6">
                  <PlayerPhoto player={live.player} className="h-28 w-28 rounded-2xl ring-4 ring-amber-400/70 sm:h-40 sm:w-40" />
                  <h3 className="min-w-0 break-words font-display text-5xl font-extrabold leading-none text-white sm:text-7xl 2xl:text-8xl">
                    {live.player.name}
                  </h3>
                </div>
                <div className="mt-6">
                  <PlayerFacts
                    player={live.player}
                    chipClass="rounded-full bg-zinc-800 px-3 py-1 text-base font-semibold text-zinc-100"
                    labelClass="text-xs uppercase tracking-wider text-zinc-400"
                    valueClass="text-lg font-semibold text-zinc-100"
                    skin="stage"
                    detailsClass="rounded-full border border-amber-400/60 px-3 py-1 text-base font-semibold text-amber-300 hover:bg-amber-400/10"
                  />
                </div>
              </div>
              <div className="flex flex-col items-start gap-4 lg:items-end lg:text-right">
                {seconds !== null && (
                  <div className="w-48">
                    <div aria-label="Time left" className={`font-display text-7xl font-extrabold tabular-nums ${seconds <= 6 ? 'text-rose-400' : 'text-zinc-50'}`}>
                      {seconds}
                      <span className="text-2xl text-zinc-400">s</span>
                    </div>
                    <ClockBar clock={clock} className="mt-2" trackClass="bg-zinc-800" />
                  </div>
                )}
                <div>
                  <p className="text-sm uppercase tracking-wider text-zinc-400">{live.high_bid ? 'Highest bid' : 'Opening bid'}</p>
                  <p className="font-display text-6xl font-extrabold tabular-nums text-amber-300 sm:text-7xl">
                    {points(live.high_bid?.amount ?? live.player.base_points)}
                  </p>
                  {highTeam ? (
                    <p className="mt-2 flex items-center gap-2 text-xl font-semibold text-zinc-100 lg:justify-end">
                      <TeamBadge team={highTeam} /> {highTeam.name}
                    </p>
                  ) : (
                    <p className="mt-2 text-zinc-400">Bids go up by {points(live.increment)}</p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <IdleStage live={live} socket={socket} outcome={outcome} />
          )}
        </section>

        {socket.error && (
          <p role="alert" className="flex items-start justify-between gap-3 rounded-xl bg-rose-500/15 px-4 py-3 text-lg font-semibold text-rose-200">
            {socket.error}
            <button type="button" className="text-sm underline" onClick={socket.clearError}>
              Dismiss
            </button>
          </p>
        )}

        <ControlDeck live={live} socket={socket} />
        <BiddingSettingsForm
          key={`${live.increment}-${live.timer_seconds}`}
          live={live}
          skin="stage"
        />
        {live.round === 'first' && live.status !== 'completed' && (
          <PlayerOrderCard auctionId={live.auction_id} skin="stage" refreshKey={`${live.players_left}-${live.player?.id ?? 0}`} />
        )}
      </div>

      <aside className="min-w-0 space-y-5">
        <section aria-label="Bid feed" className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
          <h2 className="font-display text-lg font-extrabold text-zinc-50">Bid feed</h2>
          <div className="mt-3 text-lg">
            <BidFeed bids={live.bids} teams={live.teams} rowClass="bg-zinc-800/70 text-zinc-100" mutedClass="text-zinc-400" />
          </div>
        </section>
        <TeamPanel teams={live.teams} maxPlayers={live.max_players} skin="stage" highlightTeamId={live.high_bid?.team_id} />
        <LiveTicker items={live.ticker} skin="stage" />
        <ChatPanel socket={socket} skin="stage" heightClass="h-56" />
      </aside>
    </div>
  )
}

const BIG = 'rounded-2xl px-5 py-5 text-xl font-extrabold font-display transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-amber-300'
const DECK_STYLE: Record<string, string> = {
  start_bid: 'bg-emerald-500 text-emerald-950 hover:bg-emerald-400',
  sell: 'bg-rose-500 text-white hover:bg-rose-400',
  mark_unsold: 'bg-zinc-200 text-zinc-900 hover:bg-white',
  undo_last_bid: 'border-2 border-zinc-600 text-zinc-100 hover:bg-zinc-800',
}

/** Start bid, Sell player, Unsold, Undo (Sell and Unsold work at any time), plus Pause and End. */
function ControlDeck({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const [confirmEnd, setConfirmEnd] = useState(false)
  const busy = socket.busy !== null || socket.status !== 'open'
  const paused = live.status === 'paused'

  return (
    <section aria-label="Auction controls" className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stageControls(live).map((c) => (
          <button
            key={c.action}
            type="button"
            disabled={!c.enabled || busy}
            onClick={() => void socket.run(c.action, { type: 'action', action: c.action })}
            aria-label={c.hint ? `${c.label} (${c.hint})` : c.label}
            className={`${BIG} ${DECK_STYLE[c.action]} flex flex-col items-center`}
          >
            {socket.busy === c.action ? '…' : c.label}
            <span aria-hidden className="mt-1 h-4 text-xs font-medium opacity-80">{c.hint ?? ''}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {(live.status === 'live' || paused) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void socket.run('pause', { type: 'action', action: paused ? CONTROL_ACTIONS.resume : CONTROL_ACTIONS.pause })}
            className="rounded-xl border border-zinc-600 px-5 py-3 font-semibold text-zinc-100 hover:bg-zinc-800 disabled:opacity-40"
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
        {canEnd(live) &&
          (confirmEnd ? (
            <span className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void socket.run('end', { type: 'action', action: CONTROL_ACTIONS.endAuction }).then(() => setConfirmEnd(false))}
                className="rounded-xl bg-rose-600 px-5 py-3 font-semibold text-white hover:bg-rose-500"
              >
                Yes, end the auction
              </button>
              <button type="button" onClick={() => setConfirmEnd(false)} className="px-3 py-3 text-zinc-300 underline">
                Keep going
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmEnd(true)} className="rounded-xl border border-rose-500/60 px-5 py-3 font-semibold text-rose-300 hover:bg-rose-500/10">
              End auction
            </button>
          ))}
      </div>
    </section>
  )
}

/** Between players: show the next one, run the unsold round, or start / end the auction. */
function IdleStage({ live, socket, outcome }: { live: LiveState; socket: LiveAuction; outcome: ReturnType<typeof useLastOutcome> }) {
  const busy = socket.busy !== null || socket.status !== 'open'
  const big = 'rounded-2xl bg-amber-400 px-8 py-6 font-display text-3xl font-extrabold text-zinc-950 hover:bg-amber-300 disabled:opacity-40'
  return (
    <div className="flex min-h-[18rem] flex-col items-center justify-center gap-6 text-center">
      {outcome?.kind === 'sold' && (
        <p className="font-display text-4xl font-extrabold text-emerald-300 sm:text-5xl">
          SOLD: {outcome.player.name} to {outcome.team.name} for {points(outcome.points)}
        </p>
      )}
      {outcome?.kind === 'unsold' && (
        <p className="font-display text-4xl font-extrabold text-zinc-300">{outcome.player.name} went unsold</p>
      )}
      {live.status === 'draft' && (
        <>
          <p className="text-xl text-zinc-300">The auction hasn't started.</p>
          <button type="button" disabled={busy} className={big} onClick={() => void socket.run('start', { type: 'action', action: CONTROL_ACTIONS.startAuction })}>
            Start auction
          </button>
        </>
      )}
      {live.status === 'completed' && <p className="font-display text-5xl font-extrabold text-zinc-100">The auction is over</p>}
      {live.status === 'paused' && <p className="text-2xl text-zinc-300">Paused. Press Resume to carry on.</p>}
      {canShowNext(live) && (
        <button type="button" disabled={busy} className={big} onClick={() => void socket.run('show', { type: 'action', action: CONTROL_ACTIONS.showPlayer })}>
          Show next player
        </button>
      )}
      {live.status === 'live' && live.round === 'first' && live.players_left === 0 && (
        <div className="space-y-4">
          <p className="text-xl text-zinc-300">
            Every player has been up once.{' '}
            {live.unsold_pool.length > 0 ? `${live.unsold_pool.length} unsold.` : 'Nobody is unsold.'}
          </p>
          {live.can_open_unsold_round && (
            <button type="button" disabled={busy} className={big} onClick={() => void socket.run('round', { type: 'action', action: CONTROL_ACTIONS.unsoldRound })}>
              Open the unsold round
            </button>
          )}
        </div>
      )}
      {canPickUnsold(live) && <UnsoldPicker live={live} socket={socket} />}
    </div>
  )
}

/** The unsold round: the auctioneer picks which player comes back next. */
function UnsoldPicker({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const busy = socket.busy !== null || socket.status !== 'open'
  if (live.unsold_pool.length === 0) {
    return <p className="text-xl text-zinc-300">The unsold pool is empty. You can end the auction.</p>
  }
  return (
    <div className="w-full max-w-3xl text-left">
      <h3 className="font-display text-2xl font-extrabold text-zinc-50">Unsold round: pick who comes back</h3>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {live.unsold_pool.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void socket.run(`pick-${p.id}`, { type: 'action', action: CONTROL_ACTIONS.showPlayer, player_id: p.id })}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-left hover:border-amber-400 disabled:opacity-40"
            >
              <span className="min-w-0">
                <span className="block truncate text-lg font-semibold text-zinc-50">{p.name}</span>
                <span className="text-sm text-zinc-400">
                  {[p.tier && `Tier ${p.tier}`, p.category].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold tabular-nums text-amber-300">{points(p.base_points)}</span>
                <span className="text-xs text-zinc-400">Bring back</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
