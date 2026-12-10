import { useMutation, useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'

import { errorText } from '../../api/errors'
import { removeMyTeamLogo, setMyTeamLogo } from '../../api/images'
import type { LiveState } from '../../api/realtime'
import { myTeams, renameMyTeam, type Team } from '../../api/setup'
import { RoleShell } from '../../components/RoleShell'
import { PlayersButton } from '../../components/players/PlayersDrawer'
import { SoundToggle } from '../../components/live/SoundToggle'
import { useAuctionSounds } from '../../hooks/useAuctionSounds'
import { themeOf, themeStyle } from '../../themes/themes'
import { ChatPanel } from '../../components/live/ChatPanel'
import { ClockBar, GoingCallBanner } from '../../components/live/GoingCall'
import { LiveTicker } from '../../components/live/LiveTicker'
import { ConnectionPill, LiveGate } from '../../components/live/LiveGate'
import { PlayerFacts } from '../../components/live/PlayerFacts'
import { PictureField } from '../../components/PictureField'
import { PlayerPhoto } from '../../components/live/PlayerPhoto'
import { TeamBadge, TeamPanel } from '../../components/live/TeamPanel'
import {
  parseAuctionId,
  phaseInfo,
  points,
  useAuctionClock,
  useLastOutcome,
  useLiveAuction,
  useMyTeam,
  type LiveAuction,
  type PhaseTone,
} from '../../hooks/useLiveAuction'

const SHELL = { className: 'bg-emerald-50 text-emerald-950', barClassName: 'bg-emerald-800 text-white' }

/** /bidder: the auctions this bidder has a team in. With one, open it straight away. */
export function BidderHome() {
  const teams = useQuery({ queryKey: ['my-teams'], queryFn: myTeams })
  if (teams.data?.length === 1) return <Navigate to={`/bidder/${teams.data[0].auction_id}`} replace />
  return (
    <RoleShell title="My team" {...SHELL}>
      <div className="mx-auto max-w-md space-y-3">
        {teams.isPending && <p className="text-emerald-800">Loading your teams…</p>}
        {teams.isError && (
          <p role="alert" className="rounded-xl bg-white p-4 text-red-800">
            {errorText(teams.error)}
          </p>
        )}
        {teams.data?.length === 0 && (
          <p className="rounded-2xl bg-white p-5 shadow-sm">You don't own a team yet. Ask the admin to link you to one.</p>
        )}
        {teams.data && teams.data.length > 1 && (
          <>
            <h2 className="font-display text-2xl font-extrabold">Pick an auction</h2>
            {teams.data.map((t) => (
              <Link key={t.id} to={`/bidder/${t.auction_id}`} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
                <TeamBadge team={t} />
                <span className="font-semibold">{t.name}</span>
                <span className="ml-auto text-sm text-emerald-800">Open →</span>
              </Link>
            ))}
          </>
        )}
      </div>
    </RoleShell>
  )
}

/** /bidder/:auctionId: phone-first bidding, one big Bid button (SPEC.md section 6). */
export function BidderLive() {
  const auctionId = parseAuctionId(useParams().auctionId)
  const socket = useLiveAuction(auctionId)
  const theme = socket.live?.theme
  return (
    <RoleShell
      title="Bid"
      {...SHELL}
      style={themeStyle(theme, 'bidder')}
      theme={themeOf(theme).id}
      actions={<PlayersButton auctionId={auctionId} skin="bidder" />}
    >
      <LiveGate socket={socket} skin="bidder" backTo="/bidder">
        {(live) => <BidderScreen live={live} socket={socket} />}
      </LiveGate>
    </RoleShell>
  )
}

const TONE: Record<PhaseTone, string> = {
  waiting: 'bg-emerald-100 text-emerald-900',
  showing: 'bg-sky-100 text-sky-900',
  open: 'bg-emerald-600 text-white',
  going: 'bg-amber-300 text-amber-950',
  closed: 'bg-rose-600 text-white',
  paused: 'bg-slate-200 text-slate-900',
  done: 'bg-slate-200 text-slate-900',
}

function BidderScreen({ live, socket }: { live: LiveState; socket: LiveAuction }) {
  const team = useMyTeam(live, socket.me?.user_id)
  const clock = useAuctionClock(live, socket)
  const seconds = clock.seconds
  const phase = phaseInfo(live, clock.call)
  const outcome = useLastOutcome(live)
  const outbid = useOutbid(live, team?.id ?? null)
  const leading = team !== null && live.high_bid?.team_id === team.id
  const sound = useAuctionSounds(live, seconds, clock.call)

  return (
    <div className="mx-auto max-w-md space-y-4 pb-40">
      {team ? <MyTeamCard team={team} live={live} maxBid={socket.eligibility?.max_bid ?? null} /> : (
        <p className="rounded-2xl bg-white p-4 shadow-sm">You don't have a team in this auction, so you can watch but not bid.</p>
      )}

      <GoingCallBanner live={live} clock={clock} size="md" />

      <section aria-label="Player on stage" className="overflow-hidden rounded-3xl bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <span className={`rounded-full px-3 py-1 text-sm font-bold ${TONE[phase.tone]}`} role="status">
            {phase.label}
          </span>
          <span className="flex items-center gap-2">
            <SoundToggle sound={sound} className="text-emerald-900" />
            <ConnectionPill status={socket.status} className="text-emerald-900" />
          </span>
        </div>
        {live.player ? (
          <div className="p-5 pt-3">
            <div className="flex items-center gap-4">
              <PlayerPhoto player={live.player} className="h-20 w-20 rounded-2xl ring-2 ring-emerald-200" />
              <h2 className="min-w-0 break-words font-display text-4xl font-extrabold leading-tight">{live.player.name}</h2>
            </div>
            <div className="mt-3">
              <PlayerFacts
                player={live.player}
                chipClass="rounded-full bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900"
                labelClass="text-xs uppercase tracking-wide text-emerald-700"
                valueClass="font-semibold text-emerald-950"
                columns="grid-cols-2"
                skin="bidder"
                detailsClass="rounded-full border border-emerald-300 px-2.5 py-0.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
              />
            </div>
            <div className="mt-5 flex items-end justify-between gap-3 rounded-2xl bg-emerald-950 px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wide text-emerald-200">{live.high_bid ? 'Current bid' : 'Opening bid'}</p>
                <p className="font-display text-4xl font-extrabold tabular-nums">{points(live.high_bid?.amount ?? live.player.base_points)}</p>
                <p className="truncate text-sm text-emerald-100">
                  {leading ? 'You are the highest bidder' : live.high_bid ? live.high_bid.team_name : 'No bids yet'}
                </p>
              </div>
              {seconds !== null && (
                <p aria-label="Time left" className={`font-display text-5xl font-extrabold tabular-nums ${seconds <= 6 ? 'text-rose-300' : ''}`}>
                  {seconds}s
                </p>
              )}
            </div>
            <ClockBar clock={clock} className="mt-2" trackClass="bg-emerald-100" />
          </div>
        ) : (
          <div className="p-5 pt-3">
            {outcome?.kind === 'sold' ? (
              <p className="font-display text-2xl font-extrabold">
                {outcome.team.id === team?.id ? 'You bought ' : 'SOLD: '}
                {outcome.player.name}
                {outcome.team.id === team?.id ? '' : ` to ${outcome.team.name}`} for {points(outcome.points)}
              </p>
            ) : outcome?.kind === 'unsold' ? (
              <p className="font-display text-2xl font-extrabold">{outcome.player.name} went unsold</p>
            ) : (
              <p className="text-lg text-emerald-900">
                {live.status === 'completed' ? 'The auction is over. Thanks for playing!' : 'Waiting for the auctioneer to show the next player.'}
              </p>
            )}
          </div>
        )}
      </section>

      {team && <SquadCard team={team} live={live} />}
      <details className="rounded-2xl bg-white shadow-sm">
        <summary className="cursor-pointer px-4 py-3 font-display text-lg font-extrabold">All teams</summary>
        <div className="px-1 pb-1">
          <TeamPanel teams={live.teams} maxPlayers={live.max_players} skin="bidder" highlightTeamId={team?.id} title="Points and squads" />
        </div>
      </details>
      <LiveTicker items={live.ticker} skin="bidder" />
      <ChatPanel socket={socket} skin="bidder" heightClass="h-48" />

      {team && <BidBar live={live} socket={socket} outbid={outbid} />}
    </div>
  )
}

/** True right after another team beat this team's bid, until this team bids again. */
function useOutbid(live: LiveState, teamId: number | null): boolean {
  const playerId = live.player?.id ?? null
  const leader = live.high_bid?.team_id ?? null
  const [seen, setSeen] = useState({ playerId, leader })
  const [outbid, setOutbid] = useState(false)

  // Adjust state while rendering when the leader or the player changes (no effect needed).
  if (seen.playerId !== playerId || seen.leader !== leader) {
    const samePlayer = seen.playerId === playerId
    setSeen({ playerId, leader })
    if (!samePlayer || leader === teamId) setOutbid(false)
    else if (teamId !== null && seen.leader === teamId && leader !== null) setOutbid(true)
  }
  return outbid
}

/** The one big Bid +X button, pinned to the bottom of the phone screen. */
function BidBar({ live, socket, outbid }: { live: LiveState; socket: LiveAuction; outbid: boolean }) {
  const e = socket.eligibility
  const amount = e?.next_amount ?? live.next_amount
  const canBid = Boolean(e?.can_bid) && amount !== null && socket.status === 'open'
  const sending = socket.busy === 'bid'
  const first = live.high_bid === null
  const reason = socket.status !== 'open' ? 'Reconnecting…' : (e?.reason ?? (e ? null : 'Checking your points…'))

  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-emerald-200 bg-emerald-50/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
      <div className="mx-auto max-w-md space-y-2">
        {outbid && !socket.error && (
          <p role="alert" className="rounded-xl bg-amber-200 px-3 py-2 text-center font-bold text-amber-950">
            You were outbid
          </p>
        )}
        {socket.error && (
          <p role="alert" className="rounded-xl bg-rose-100 px-3 py-2 text-center font-semibold text-rose-900">
            {socket.error}
          </p>
        )}
        <button
          type="button"
          disabled={!canBid || sending}
          onClick={() => amount !== null && void socket.run('bid', { type: 'bid', amount })}
          className="w-full rounded-2xl bg-emerald-600 py-5 font-display text-3xl font-extrabold text-white shadow-lg shadow-emerald-900/20 transition active:scale-[0.98] disabled:bg-emerald-200 disabled:text-emerald-900 disabled:shadow-none"
        >
          {sending ? 'Bidding…' : amount === null ? 'Bid' : `Bid ${points(amount)}`}
          {amount !== null && !sending && (
            <span className="ml-2 align-middle text-lg font-bold opacity-80">{first ? 'opening' : `+${points(live.increment)}`}</span>
          )}
        </button>
        {!canBid && reason && <p className="text-center text-sm font-medium text-emerald-900">{reason}</p>}
      </div>
    </div>
  )
}

const LOGO_TONE = {
  button: 'rounded-xl bg-emerald-100 px-3 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-200',
  muted: 'text-sm text-emerald-800',
  error: 'text-sm font-medium text-red-800',
}

function MyTeamCard({ team, live, maxBid }: { team: Team; live: LiveState; maxBid: number | null }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(team.name)
  const rename = useMutation({
    mutationFn: () => renameMyTeam(team.id, name.trim()),
    onSuccess: () => setEditing(false), // the new name arrives with the server's broadcast
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (name.trim()) rename.mutate()
  }

  return (
    <section className="overflow-hidden rounded-2xl bg-white shadow-sm" aria-label="Your team">
      <div className="h-2" style={{ backgroundColor: team.colour }} />
      <div className="p-4">
        {editing ? (
          <form onSubmit={onSubmit} className="space-y-3">
            <label className="block text-sm font-medium text-emerald-900">
              Team name
              <input
                className="mt-1 w-full rounded-xl border border-emerald-300 px-3 py-3 text-lg outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30"
                value={name}
                maxLength={80}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div>
              <span className="block text-sm font-medium text-emerald-900">Team logo</span>
              <div className="mt-1">
                <PictureField
                  label="logo"
                  url={team.logo_url}
                  preview="h-14 w-14 rounded-xl bg-white object-contain"
                  tone={LOGO_TONE}
                  onUpload={(file) => setMyTeamLogo(team.id, file)}
                  onRemove={() => removeMyTeamLogo(team.id)}
                />
              </div>
            </div>
            {rename.isError && (
              <p role="alert" className="text-sm font-medium text-red-800">
                {errorText(rename.error)}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" disabled={!name.trim() || rename.isPending} className="flex-1 rounded-xl bg-emerald-700 py-3 font-semibold text-white disabled:opacity-50">
                {rename.isPending ? 'Saving…' : 'Save name'}
              </button>
              <button type="button" className="rounded-xl border border-emerald-300 px-4 py-3 font-semibold text-emerald-900" onClick={() => (setName(team.name), setEditing(false))}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center gap-3">
            <TeamBadge team={team} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-display text-xl font-extrabold">{team.name}</h2>
              <button type="button" className="text-sm font-semibold text-emerald-700 underline-offset-4 hover:underline" onClick={() => (setName(team.name), setEditing(true))}>
                Rename or change logo
              </button>
            </div>
            <div className="text-right">
              <p className="font-display text-3xl font-extrabold tabular-nums">{points(team.points_left)}</p>
              <p className="text-xs text-emerald-800">points left</p>
            </div>
          </div>
        )}
        <p className="mt-3 flex justify-between text-sm text-emerald-900">
          <span>
            {team.players.length}/{live.max_players} players
            {live.min_players > 0 && ` · need ${live.min_players}`}
          </span>
          {maxBid !== null && <span>Max bid now {points(Math.max(0, maxBid))}</span>}
        </p>
      </div>
    </section>
  )
}

function SquadCard({ team, live }: { team: Team; live: LiveState }) {
  const tiers = Object.entries(live.tier_limits)
  return (
    <section aria-label="Your squad" className="rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-display text-lg font-extrabold">Your squad</h2>
      {tiers.length > 0 && (
        <p className="mt-1 text-sm text-emerald-800">
          {tiers.map(([tier, max]) => `${tier}: ${team.players.filter((p) => p.tier === tier).length}/${max}`).join(' · ')}
        </p>
      )}
      {team.players.length === 0 ? (
        <p className="mt-2 text-emerald-800">No players yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-emerald-100">
          {team.players.map((p) => (
            <li key={p.id} className="flex items-center justify-between py-2">
              <span>
                {p.is_captain && <span title="Captain">© </span>}
                <span className="font-semibold">{p.name}</span>
                {p.tier && <span className="text-sm text-emerald-800"> · Tier {p.tier}</span>}
              </span>
              <span className="tabular-nums font-semibold">{p.is_captain ? 'Captain' : points(p.points)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
