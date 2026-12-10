import { useMutation } from '@tanstack/react-query'
import type { CSSProperties } from 'react'

import { errorText } from '../../../api/errors'
import type { BidEligibility, LiveState } from '../../../api/realtime'
import { setMyTeamFormation, type Team, type TeamPlayer } from '../../../api/setup'
import { TeamBadge } from '../../../components/live/TeamPanel'
import { points } from '../../../hooks/useLiveAuction'
import { ifYouWin, pitchPlan, positionOf, POSITION_NAMES, POSITIONS, squadByPosition, tierPrices, type Position } from './plan'

export const CARD = 'rounded-2xl bg-white p-4 shadow-sm'
const H = 'font-display text-lg font-extrabold text-emerald-950'
const MUTED = 'text-sm text-emerald-800'

/** League table strip (idea 5): every team's points, squad and tier slots, always in view. */
export function LeagueStrip({ live, myTeamId }: { live: LiveState; myTeamId: number | null }) {
  const tiers = Object.entries(live.tier_limits)
  return (
    <section aria-label="League table" className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.max(1, live.teams.length)}, minmax(0, 1fr))` }}>
      {live.teams.map((t) => {
        const mine = t.id === myTeamId
        const top = t.id === live.high_bid?.team_id
        return (
          <div
            key={t.id}
            className={`rounded-xl bg-white px-4 py-3 shadow-sm ring-2 ${top ? 'ring-amber-400' : mine ? 'ring-emerald-600' : 'ring-transparent'}`}
            data-top-bid={top || undefined}
          >
            <div className="flex items-center gap-2">
              <TeamBadge team={t} />
              <span className="min-w-0 flex-1 truncate font-semibold text-emerald-950">
                {t.name}
                {mine && <span className="ml-1.5 rounded bg-emerald-700 px-1.5 py-0.5 text-[0.65rem] font-bold uppercase text-white">You</span>}
                {top && <span className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[0.65rem] font-bold uppercase text-amber-950">Top bid</span>}
              </span>
              <span className="font-display text-xl font-extrabold tabular-nums text-emerald-950">{points(t.points_left)}</span>
            </div>
            <p className="mt-1 text-xs text-emerald-800">
              {t.players.length}/{live.max_players} players
              {tiers.length > 0 && ' · '}
              {tiers.map(([tier, max]) => `${tier} ${t.players.filter((p) => p.tier === tier).length}/${max}`).join(' · ')}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-emerald-100">
              <div className="h-full rounded-full" style={{ width: `${t.points_budget ? (100 * t.points_left) / t.points_budget : 0}%`, backgroundColor: t.colour }} />
            </div>
          </div>
        )
      })}
    </section>
  )
}

/** Budget planner (earlier idea 3): points, max bid, per-slot budget and "if you win at X". */
export function BudgetPlanner({ live, team, eligibility }: { live: LiveState; team: Team; eligibility: BidEligibility | null }) {
  const needed = Math.max(0, live.min_players - team.players.length)
  const max = eligibility?.max_bid ?? null
  const next = eligibility?.next_amount ?? live.next_amount
  const preview = live.player && next !== null ? ifYouWin(team, live, next) : null
  return (
    <section aria-label="Budget planner" className={CARD}>
      <h2 className={H}>Budget planner</h2>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div>
          <p className="font-display text-4xl font-extrabold tabular-nums text-emerald-950">{points(team.points_left)}</p>
          <p className={MUTED}>points left of {points(team.points_budget)}</p>
        </div>
        {max !== null && (
          <div className="text-right">
            <p className="font-display text-2xl font-extrabold tabular-nums text-emerald-950">{points(Math.max(0, max))}</p>
            <p className={MUTED}>max bid now</p>
          </div>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-emerald-100">
        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${team.points_budget ? (100 * team.points_left) / team.points_budget : 0}%` }} />
      </div>
      <p className={`mt-2 flex justify-between ${MUTED}`}>
        <span>{needed > 0 ? `Need ${needed} more for the minimum ${live.min_players}` : 'Minimum squad reached'}</span>
        {needed > 0 && <span>≈ {points(Math.floor(team.points_left / needed))} per slot</span>}
      </p>
      {preview && next !== null && (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
          <b>If you win at {points(next)}:</b> {points(preview.pointsLeft)} left · max next bid {points(preview.maxNext)}
          {preview.stillNeeded > 0 ? ` · ${preview.stillNeeded} more needed` : ''}
        </p>
      )}
    </section>
  )
}

// Rows of the pitch from the attack down; spots spread evenly across each row.
const ROWS: { pos: Position; top: number }[] = [
  { pos: 'FWD', top: 14 },
  { pos: 'MID', top: 40 },
  { pos: 'DEF', top: 66 },
  { pos: 'GK', top: 89 },
]

/** Last word of a name, so labels fit on the pitch. */
function surname(name: string): string {
  const parts = name.trim().split(/\s+/)
  return parts[parts.length - 1] ?? name
}

/**
 * Squad on a pitch (idea 3): the side is the admin's minimum squad (7 means 7 a side) in the
 * team's own formation; the rest of the maximum squad sits on the bench as substitutes.
 */
export function SquadPitch({ live, team }: { live: LiveState; team: Team }) {
  const plan = pitchPlan(team)
  const { formation, shape } = plan
  const options = team.formation_options?.length ? team.formation_options : [formation]
  const side = team.side_size ?? POSITIONS.reduce((n, p) => n + shape[p], 0)
  const ghostPos = live.player ? positionOf(live.player.category) : null
  const ghostOnPitch = ghostPos !== null && plan.onPitch[ghostPos].length < shape[ghostPos]
  const change = useMutation({ mutationFn: (f: string) => setMyTeamFormation(team.id, f) })

  const spot = (key: string, label: string, p: TeamPlayer | undefined, ghost: boolean, style: CSSProperties, extra = '') => (
    <div key={key} className={`px-0.5 text-center text-[0.7rem] font-bold leading-tight text-white drop-shadow ${extra}`} style={style}>
      <span
        className={`mx-auto mb-1 grid h-9 w-9 place-items-center rounded-full border-2 text-[0.65rem] ${
          p ? 'border-white bg-blue-800' : ghost ? 'border-amber-100 bg-amber-400 text-amber-950' : 'border-dashed border-white/80'
        }`}
      >
        {label}
      </span>
      <span className="block truncate" title={p?.name ?? (ghost ? live.player?.name : undefined)}>
        {p ? surname(p.name) : ghost ? `${surname(live.player?.name ?? '')}?` : 'empty'}
      </span>
      {p && <span className="block text-[0.65rem] font-semibold text-white/85">{p.is_captain ? 'Captain' : points(p.points)}</span>}
    </div>
  )

  return (
    <section aria-label="Squad on the pitch" className={CARD}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={H}>
          My squad · {team.players.length}/{live.max_players}
        </h2>
        <label className="flex items-center gap-2 text-sm font-medium text-emerald-900">
          Formation
          <select
            className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-sm font-semibold text-emerald-950"
            value={formation}
            disabled={change.isPending || live.status === 'completed' || options.length < 2}
            onChange={(e) => change.mutate(e.target.value)}
          >
            {options.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
        {side} a side{team.substitutes ? ` + ${team.substitutes} substitute${team.substitutes === 1 ? '' : 's'}` : ''} · set by the admin's squad size
      </p>
      <div className="relative mt-2 h-80 overflow-hidden rounded-xl border-2 border-white/80 bg-[repeating-linear-gradient(0deg,#15803d_0_32px,#16a34a_32px_64px)]" role="img" aria-label={`Formation ${formation}, ${side} a side`}>
        <div aria-hidden className="absolute inset-x-0 top-1/2 border-t-2 border-white/60" />
        <div aria-hidden className="absolute left-1/2 top-0 h-12 w-32 -translate-x-1/2 border-2 border-t-0 border-white/60" />
        <div aria-hidden className="absolute bottom-0 left-1/2 h-12 w-32 -translate-x-1/2 border-2 border-b-0 border-white/60" />
        {ROWS.filter(({ pos }) => shape[pos] > 0).map(({ pos, top }) => {
          const slots = shape[pos]
          const have = plan.onPitch[pos]
          return Array.from({ length: slots }, (_, i) =>
            spot(
              `${pos}-${i}`,
              pos,
              have[i],
              !have[i] && ghostOnPitch && ghostPos === pos && i === have.length,
              { position: 'absolute', left: `${((i + 1) * 100) / (slots + 1)}%`, top: `${top}%`, width: `${100 / (slots + 1)}%`, transform: 'translate(-50%, -50%)' },
            ),
          )
        })}
      </div>
      {plan.benchSlots > 0 && (
        <div role="group" aria-label="Substitutes" className="mt-2 rounded-xl bg-emerald-900 px-2 pb-2 pt-1.5">
          <p className="mb-1 px-1 text-[0.7rem] font-bold uppercase tracking-wide text-emerald-100">
            Bench · {plan.bench.length}/{plan.benchSlots} substitutes
          </p>
          <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(plan.benchSlots, 5)}, minmax(0, 1fr))` }}>
            {Array.from({ length: plan.benchSlots }, (_, i) => {
              const p = plan.bench[i]
              const ghost = !p && !ghostOnPitch && ghostPos !== null && i === plan.bench.length
              return spot(`sub-${i}`, p ? (positionOf(p.category) ?? 'SUB') : ghost && ghostPos ? ghostPos : 'SUB', p, ghost, {})
            })}
          </div>
        </div>
      )}
      <p className="mt-2 text-xs text-emerald-800">
        {POSITIONS.map((p) => `${p} ${plan.onPitch[p].length}/${shape[p]}`).join(' · ')} · yellow = player on stage
      </p>
      {change.isError && <p role="alert" className="mt-1 text-sm font-medium text-red-800">{errorText(change.error)}</p>}
    </section>
  )
}

/** Scout notes (idea 6): is the player on stage right for my team? */
export function ScoutNotes({ live, team, eligibility }: { live: LiveState; team: Team; eligibility: BidEligibility | null }) {
  const player = live.player
  if (!player) {
    return (
      <section aria-label="Scout notes" className={CARD}>
        <h2 className={H}>🔎 Scout notes</h2>
        <p className={`mt-1 ${MUTED}`}>Notes for your team appear when a player is on stage.</p>
      </section>
    )
  }
  const notes: { icon: string; text: string; strong?: boolean }[] = []
  const max = eligibility?.max_bid ?? null
  const next = eligibility?.next_amount ?? live.next_amount
  if (max !== null && next !== null) {
    notes.push(next <= max ? { icon: '✅', text: `You can afford the next bid: max bid ${points(Math.max(0, max))}` } : { icon: '⛔', text: `The next bid (${points(next)}) is over your max bid ${points(Math.max(0, max))}` })
  }
  const tierMax = player.tier ? live.tier_limits[player.tier] : undefined
  if (tierMax !== undefined) {
    const used = team.players.filter((p) => p.tier === player.tier).length
    notes.push(used < tierMax ? { icon: '✅', text: `You have a tier ${player.tier} slot (${used}/${tierMax} used)` } : { icon: '⛔', text: `Your tier ${player.tier} slots are full (${used}/${tierMax})` })
  }
  const pos = positionOf(player.category)
  if (pos) {
    const { formation, shape, bench, benchSlots } = pitchPlan(team)
    const have = squadByPosition(team.players)[pos].length
    const name = POSITION_NAMES[pos].toLowerCase()
    if (have === 0) notes.push({ icon: '⭐', text: `You have no ${name} yet`, strong: true })
    else if (have < shape[pos]) notes.push({ icon: '👍', text: `Your ${formation} has room for ${shape[pos] - have} more ${name}${shape[pos] - have > 1 ? 's' : ''}` })
    else if (bench.length < benchSlots) notes.push({ icon: 'ℹ️', text: `Your ${formation} has its ${name}s; this one would be a substitute` })
    else notes.push({ icon: 'ℹ️', text: `Your ${formation} already has its ${name}s and the bench is full` })
    const left = live.to_come_by_position[pos] ?? 0
    notes.push({ icon: left <= 2 ? '⚠️' : 'ℹ️', text: `${left} other ${POSITION_NAMES[pos].toLowerCase()}${left === 1 ? '' : 's'} still to come` })
  }
  if (player.tier) {
    const prices = tierPrices(live, player.tier)
    notes.push(
      prices.length
        ? { icon: 'ℹ️', text: `Tier ${player.tier} players have sold for ${points(Math.min(...prices))} to ${points(Math.max(...prices))} (average ${points(Math.round(prices.reduce((a, b) => a + b, 0) / prices.length))})` }
        : { icon: 'ℹ️', text: `No tier ${player.tier} player has sold yet` },
    )
  }
  return (
    <section aria-label="Scout notes" className={CARD}>
      <h2 className={H}>🔎 Scout notes for {team.name}</h2>
      <ul className="mt-2 space-y-1.5 text-sm text-emerald-950">
        {notes.map((n) => (
          <li key={n.text} className={n.strong ? 'font-bold' : ''}>
            <span aria-hidden className="mr-1.5">{n.icon}</span>
            {n.text}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Bidding war chart (idea 4): every bid on the player on stage as a step chart. */
export function BidWarChart({ live, myTeamId }: { live: LiveState; myTeamId: number | null }) {
  const bids = [...live.bids].reverse() // oldest first
  const colour = new Map(live.teams.map((t) => [t.id, t.colour]))
  const W = 640
  const Hh = 180
  const pad = { l: 44, r: 16, t: 14, b: 22 }
  if (!live.player) return null
  const base = live.player.base_points
  const top = Math.max(base + live.increment, ...bids.map((b) => b.amount))
  const lo = Math.max(0, base - live.increment)
  const y = (v: number) => pad.t + (Hh - pad.t - pad.b) * (1 - (v - lo) / Math.max(1, top - lo))
  const step = (W - pad.l - pad.r) / Math.max(1, bids.length)
  const x = (i: number) => pad.l + step * i
  const path = bids.map((b, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(i === 0 ? b.amount : bids[i - 1].amount)} L${x(i)},${y(b.amount)} L${x(i + 1)},${y(b.amount)}`).join(' ')
  const counts = new Map<number, number>()
  for (const b of bids) counts.set(b.team_id, (counts.get(b.team_id) ?? 0) + 1)

  return (
    <section aria-label="Bidding war" className={CARD}>
      <div className="flex items-center justify-between">
        <h2 className={H}>Bidding war · {live.player.name}</h2>
        <span className={MUTED}>
          {bids.length} bid{bids.length === 1 ? '' : 's'}
        </span>
      </div>
      {bids.length === 0 ? (
        <p className={`mt-2 ${MUTED}`}>No bids yet. Opening bid {points(base)}.</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${Hh}`} className="mt-2 w-full" role="img" aria-label={`Price went from ${points(bids[0].amount)} to ${points(bids[bids.length - 1].amount)}`}>
            {[lo, (lo + top) / 2, top].map((v) => (
              <g key={v}>
                <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="#d1fae5" />
                <text x={4} y={y(v) + 4} fontSize="11" fill="#065f46">
                  {Math.round(v)}
                </text>
              </g>
            ))}
            <path d={path} fill="none" stroke="#064e3b" strokeWidth="2.5" />
            {bids.map((b, i) => (
              <circle key={b.id} cx={x(i)} cy={y(b.amount)} r={b.team_id === myTeamId ? 7 : 5.5} fill={colour.get(b.team_id) ?? '#999'} stroke="#fff" strokeWidth="2" />
            ))}
          </svg>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-emerald-900">
            {live.teams
              .filter((t) => counts.has(t.id))
              .map((t) => (
                <span key={t.id}>
                  <span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ backgroundColor: t.colour }} />
                  {t.id === myTeamId ? 'You' : t.name} · {counts.get(t.id)} bid{counts.get(t.id) === 1 ? '' : 's'}
                </span>
              ))}
          </p>
        </>
      )}
    </section>
  )
}

/** Rivals board (earlier idea 4): who can still buy the player on stage. */
export function RivalsBoard({ live, myTeamId }: { live: LiveState; myTeamId: number | null }) {
  if (!live.player) return null
  const byId = new Map(live.rivals.map((r) => [r.team_id, r]))
  const tier = live.player.tier
  const tierMax = tier ? live.tier_limits[tier] : undefined
  const open = live.phase === 'bidding' && live.status === 'live'
  return (
    <section aria-label="Rivals" className={CARD}>
      <h2 className={H}>Rivals: who can still buy this player?</h2>
      <table className="mt-2 w-full text-left text-sm">
        <thead className="text-xs text-emerald-800">
          <tr>
            <th className="py-1.5 font-semibold">Team</th>
            <th className="py-1.5 font-semibold">Points left</th>
            <th className="py-1.5 font-semibold">Max bid</th>
            {tierMax !== undefined && <th className="py-1.5 font-semibold">Tier {tier} slots</th>}
            <th className="py-1.5 font-semibold">Next bid {live.next_amount !== null ? points(live.next_amount) : ''}</th>
          </tr>
        </thead>
        <tbody>
          {live.teams.map((t) => {
            const r = byId.get(t.id)
            const leading = live.high_bid?.team_id === t.id
            const used = t.players.filter((p) => p.tier === tier).length
            return (
              <tr key={t.id} className="border-t border-emerald-100 text-emerald-950">
                <td className="py-1.5">
                  <span aria-hidden className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.colour }} />
                  {t.id === myTeamId ? <b>You · </b> : null}
                  {t.name}
                </td>
                <td className="py-1.5 tabular-nums">{points(t.points_left)}</td>
                <td className="py-1.5 tabular-nums">{r ? points(r.max_bid) : '-'}</td>
                {tierMax !== undefined && <td className="py-1.5 tabular-nums">{Math.max(0, tierMax - used)} left</td>}
                <td className={`py-1.5 font-semibold ${leading ? 'text-amber-700' : r?.can_bid ? 'text-emerald-700' : 'text-red-800'}`}>
                  {leading ? 'Leading' : !open ? 'Waiting for Start bid' : r?.can_bid ? 'Can bid' : (r?.reason ?? "Can't bid")}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

/** Coming up next with a watchlist (earlier idea 5). Starred players trigger the alerts. */
export function UpcomingWatchlist({ live, starred, toggle }: { live: LiveState; starred: Set<number>; toggle: (id: number) => void }) {
  return (
    <section aria-label="Coming up next" className="rounded-2xl bg-white/10 p-4">
      <h2 className="font-display text-base font-extrabold">Coming up next · watchlist</h2>
      {live.upcoming.length === 0 ? (
        <p className="mt-1 text-sm opacity-80">{live.round === 'unsold' ? 'Unsold round: the auctioneer picks who comes back.' : 'Nobody left in the first round.'}</p>
      ) : (
        <ul className="mt-2 divide-y divide-white/10 text-sm">
          {live.upcoming.map((p) => {
            const on = starred.has(p.id)
            return (
              <li key={p.id} className="flex items-center gap-2 py-1.5">
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${on ? 'Remove' : 'Add'} ${p.name} ${on ? 'from' : 'to'} your watchlist`}
                  onClick={() => toggle(p.id)}
                  className={`text-lg leading-none ${on ? 'text-amber-300' : 'opacity-60 hover:opacity-100'}`}
                >
                  {on ? '★' : '☆'}
                </button>
                <span className="min-w-0 flex-1 truncate">
                  {p.name} <span className="opacity-75">· {positionOf(p.category) ?? p.category}{p.tier ? ` · ${p.tier}` : ''}</span>
                </span>
                <span className="font-semibold tabular-nums">{points(p.base_points)}</span>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-2 text-xs opacity-75">★ gives you a heads-up when that player comes on stage.</p>
    </section>
  )
}
