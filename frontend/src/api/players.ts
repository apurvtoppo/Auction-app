// Mirrors backend/app/schemas/lobby.py (PlayerList) and the admin player endpoints in
// backend/app/routers/auctions.py. Keep them in step.
import { apiFetch } from './client'
import type { AuctionSummary } from './live'

export type PlayerStatus = 'available' | 'in_play' | 'sold' | 'unsold'

export interface PlayerEntry {
  id: number
  position: number
  name: string
  category: string
  tier: string
  base_points: number
  is_captain: boolean
  photo_url?: string | null
  attributes: Record<string, unknown>
  status: PlayerStatus
  sold_team_id: number | null
  sold_team_name: string | null
  sold_points: number | null
  /** 1-based place in the first-round play order; null for captains and players left out. */
  order_no?: number | null
  /** Not in this auction: past the total number of players the admin or auctioneer set. */
  left_out?: boolean
}

export interface PlayerList {
  auction: AuctionSummary
  /** In play order (SPEC 4.8): first-round order, then players left out, then captains. */
  players: PlayerEntry[]
}

export interface PlayerInput {
  name?: string
  category?: string
  tier?: string
  base_points?: number
  is_captain?: boolean
}

/** Admin, auctioneer and bidders: every player in an auction with their status. */
export function playerList(auctionId: number): Promise<PlayerList> {
  return apiFetch<PlayerList>(`/lobby/auctions/${auctionId}/players`)
}

/** Admin only. */
export function addPlayer(auctionId: number, body: PlayerInput): Promise<unknown> {
  return apiFetch(`/auctions/${auctionId}/players`, { method: 'POST', body: JSON.stringify(body) })
}

/** Admin only: send just the fields that changed. */
export function updatePlayer(auctionId: number, playerId: number, body: PlayerInput): Promise<unknown> {
  return apiFetch(`/auctions/${auctionId}/players/${playerId}`, { method: 'PATCH', body: JSON.stringify(body) })
}

/** Admin only. */
export function deletePlayer(auctionId: number, playerId: number): Promise<void> {
  return apiFetch<void>(`/auctions/${auctionId}/players/${playerId}`, { method: 'DELETE' })
}
