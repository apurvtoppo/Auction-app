// Pure helpers for the bidder PC screen, kept apart so they can be tested.
import type { LiveState } from '../../../api/realtime'
import type { Team, TeamPlayer } from '../../../api/setup'

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD'
export const POSITIONS: Position[] = ['GK', 'DEF', 'MID', 'FWD']
export const POSITION_NAMES: Record<Position, string> = { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' }

const ALIASES: Record<Position, string[]> = {
  GK: ['gk', 'goalkeeper', 'goal keeper', 'keeper', 'goalie'],
  DEF: ['def', 'defender', 'defence', 'defense', 'cb', 'lb', 'rb', 'centre back', 'full back'],
  MID: ['mid', 'midfielder', 'midfield', 'cm', 'dm', 'am', 'winger'],
  FWD: ['fwd', 'forward', 'striker', 'st', 'cf', 'attacker'],
}

/** GK, DEF, MID or FWD for a category (mirrors services/formation.py), or null. */
export function positionOf(category: string | undefined): Position | null {
  const key = (category ?? '').toLowerCase().replace(/-/g, ' ').split(/\s+/).filter(Boolean).join(' ')
  for (const p of POSITIONS) if (ALIASES[p].includes(key)) return p
  return null
}

/** The max-bid rule (SPEC 4.1): points left minus what the rest of the minimum squad needs. */
export function maxBid(pointsLeft: number, squadSize: number, minPlayers: number, lowestBase: number): number {
  const needed = Math.max(0, minPlayers - squadSize)
  return pointsLeft - Math.max(0, needed - 1) * lowestBase
}

export interface WinPreview {
  pointsLeft: number
  maxNext: number
  stillNeeded: number
}

/** "If you win at X": what is left afterwards. */
export function ifYouWin(team: Team, live: LiveState, amount: number): WinPreview {
  const pointsLeft = team.points_left - amount
  const size = team.players.length + 1
  return {
    pointsLeft,
    maxNext: Math.max(0, maxBid(pointsLeft, size, live.min_players, live.lowest_base_to_come)),
    stillNeeded: Math.max(0, live.min_players - size),
  }
}

/** The team's players grouped by position; players with another category go to the bench. */
export function squadByPosition(players: TeamPlayer[]): Record<Position | 'bench', TeamPlayer[]> {
  const out: Record<Position | 'bench', TeamPlayer[]> = { GK: [], DEF: [], MID: [], FWD: [], bench: [] }
  for (const p of players) out[positionOf(p.category) ?? 'bench'].push(p)
  return out
}

/** Prices paid for non-captains in one tier, across every team. */
export function tierPrices(live: LiveState, tier: string): number[] {
  return live.teams.flatMap((t) => t.players.filter((p) => !p.is_captain && p.tier === tier).map((p) => p.points))
}

/** GK, DEF, MID and FWD places in a formation such as 2-3-1 (mirrors shape() in services/formation.py). */
export function formationShape(formation: string): Record<Position, number> {
  const lines = formation.split('-').map((n) => Number.parseInt(n, 10) || 0)
  if (lines.length === 1) return { GK: 1, DEF: 0, MID: lines[0], FWD: 0 }
  if (lines.length === 2) return { GK: 1, DEF: lines[0], MID: 0, FWD: lines[1] }
  return { GK: 1, DEF: lines[0], MID: lines.slice(1, -1).reduce((a, b) => a + b, 0), FWD: lines[lines.length - 1] }
}

export interface PitchPlan {
  formation: string
  shape: Record<Position, number>
  onPitch: Record<Position, TeamPlayer[]>
  /** Players beyond the formation's places, or with no football position. */
  bench: TeamPlayer[]
  /** Bench places to draw: the substitutes allowed, or more if the bench already holds more. */
  benchSlots: number
}

/** Who plays where: each position fills the formation's places, the rest sit on the bench. */
export function pitchPlan(team: Team): PitchPlan {
  const formation = team.formation ?? team.formation_options?.[0] ?? '4-3-3'
  const shape = formationShape(formation)
  const grouped = squadByPosition(team.players)
  const onPitch = { GK: [], DEF: [], MID: [], FWD: [] } as Record<Position, TeamPlayer[]>
  const bench: TeamPlayer[] = []
  for (const pos of POSITIONS) {
    onPitch[pos] = grouped[pos].slice(0, shape[pos])
    bench.push(...grouped[pos].slice(shape[pos]))
  }
  bench.push(...grouped.bench)
  return { formation, shape, onPitch, bench, benchSlots: Math.max(team.substitutes ?? 0, bench.length) }
}
