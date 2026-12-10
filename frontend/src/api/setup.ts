// Mirrors backend/app/schemas/auction.py (auction setup). Keep the two in step.
import { apiFetch } from './client'
import type { AuctionStatus } from './imports'

export const THEMES = ['classic', 'ipl', 'quiz', 'retro'] as const
export type Theme = (typeof THEMES)[number]
export const THEME_LABELS: Record<Theme, string> = {
  classic: 'Classic',
  ipl: 'Stadium Lights',
  quiz: 'Quiz-show',
  retro: 'Retro-arcade',
}

export interface AuctionRules {
  id: number
  name: string
  status: AuctionStatus
  theme: string
  sounds_enabled: boolean
  starting_points: number
  increment: number
  timer_enabled: boolean
  timer_seconds: number
  /** null means late bids never add time. */
  late_bid_reset_seconds: number | null
  min_players: number
  max_players: number
  tier_limits: Record<string, number>
}

export interface RulesUpdate {
  name?: string
  theme?: Theme
  sounds_enabled?: boolean
  starting_points?: number
  apply_points_to_all_teams?: boolean
  increment?: number
  timer_seconds?: number
  min_players?: number
  max_players?: number
  tier_limits?: Record<string, number>
}

export interface TeamPlayer {
  id: number
  name: string
  tier: string
  /** The player's position or category, e.g. Goalkeeper. */
  category?: string
  points: number
  is_captain: boolean
}

export interface Team {
  id: number
  auction_id: number
  name: string
  colour: string
  logo: string
  /** An uploaded logo picture; shown instead of the emoji when set. */
  logo_url?: string | null
  points_budget: number
  points_left: number
  owner_user_id: number | null
  owner_name: string | null
  /** The bidder's chosen formation for the squad pitch, e.g. 4-3-3 (a guide, not a rule). */
  formation?: string
  players: TeamPlayer[]
}

export interface TeamInput {
  name?: string
  colour?: string
  logo?: string
  points_budget?: number
  owner_user_id?: number | null
}

export interface SetupPlayer {
  id: number
  name: string
  tier: string
  base_points: number
  is_captain: boolean
}

export interface SetupCheck {
  level: 'error' | 'warning'
  message: string
}

export interface AuctionSetup {
  auction: AuctionRules
  teams: Team[]
  player_count: number
  captain_count: number
  unassigned_captains: SetupPlayer[]
  tiers_in_use: Record<string, number>
  checks: SetupCheck[]
  ready: boolean
}

const json = (body: unknown) => JSON.stringify(body)

export function getSetup(auctionId: number): Promise<AuctionSetup> {
  return apiFetch<AuctionSetup>(`/auctions/${auctionId}/setup`)
}

export function updateRules(auctionId: number, body: RulesUpdate): Promise<AuctionRules> {
  return apiFetch<AuctionRules>(`/auctions/${auctionId}`, { method: 'PATCH', body: json(body) })
}

export function createTeam(auctionId: number, body: TeamInput): Promise<Team> {
  return apiFetch<Team>(`/auctions/${auctionId}/teams`, { method: 'POST', body: json(body) })
}

export function updateTeam(auctionId: number, teamId: number, body: TeamInput): Promise<Team> {
  return apiFetch<Team>(`/auctions/${auctionId}/teams/${teamId}`, { method: 'PATCH', body: json(body) })
}

export function deleteTeam(auctionId: number, teamId: number): Promise<void> {
  return apiFetch<void>(`/auctions/${auctionId}/teams/${teamId}`, { method: 'DELETE' })
}

export function assignCaptain(auctionId: number, playerId: number, teamId: number | null): Promise<unknown> {
  return apiFetch(`/auctions/${auctionId}/players/${playerId}/team`, {
    method: 'PUT',
    body: json({ team_id: teamId }),
  })
}

export function myTeams(): Promise<Team[]> {
  return apiFetch<Team[]>('/me/teams')
}

/** The formations a bidder can pick for their squad pitch (mirrors services/formation.py). */
export const FORMATIONS: Record<string, Record<'GK' | 'DEF' | 'MID' | 'FWD', number>> = {
  '4-3-3': { GK: 1, DEF: 4, MID: 3, FWD: 3 },
  '4-4-2': { GK: 1, DEF: 4, MID: 4, FWD: 2 },
  '4-2-3-1': { GK: 1, DEF: 4, MID: 5, FWD: 1 },
  '3-5-2': { GK: 1, DEF: 3, MID: 5, FWD: 2 },
  '3-4-3': { GK: 1, DEF: 3, MID: 4, FWD: 3 },
  '5-3-2': { GK: 1, DEF: 5, MID: 3, FWD: 2 },
}

export function setMyTeamFormation(teamId: number, formation: string): Promise<Team> {
  return apiFetch<Team>(`/me/teams/${teamId}/formation`, { method: 'PUT', body: json({ formation }) })
}

export function renameMyTeam(teamId: number, name: string): Promise<Team> {
  return apiFetch<Team>(`/me/teams/${teamId}`, { method: 'PATCH', body: json({ name }) })
}
