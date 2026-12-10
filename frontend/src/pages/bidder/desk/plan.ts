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
