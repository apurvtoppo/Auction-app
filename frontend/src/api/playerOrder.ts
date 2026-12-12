// Mirrors PlayerOrderOut / PlayerOrderUpdate in backend/app/schemas/auction.py.
import { apiFetch } from './client'
import type { PlayerStatus } from './players'

export type OrderGroupBy = 'none' | 'tier' | 'category'
export type OrderWithin = 'entry' | 'random'
export type OrderPick = 'random' | 'manual'

export interface OrderPlayer {
  id: number
  name: string
  tier: string
  category: string
  base_points: number
  status: PlayerStatus
}

/** A tier block that runs before everyone else: `count` players from `tier`. */
export interface OrderBlockInput {
  tier: string
  count: number
  pick: OrderPick
  /** Hand-picked players, in the order they come up (pick = manual). */
  player_ids: number[]
}

export interface OrderBlock extends OrderBlockInput {
  /** Players the block really has; less than `count` when the tier runs short. */
  found: number
}

export interface OrderGroup {
  /** "" for players with no tier or category. */
  name: string
  /** 1-based tier block number, or null for players after the blocks. */
  block: number | null
  players: OrderPlayer[]
}

export interface PlayerOrder {
  group_by: OrderGroupBy
  groups: string[]
  within: OrderWithin
  blocks: OrderBlock[]
  /** Players in the first round; null = every player. */
  total: number | null
  /** Players who can be auctioned (captains left out). */
  player_count: number
  /** Not in the first round because of `total`. */
  left_out: OrderPlayer[]
  /** First-round players still to come, grouped, in the order they will come up. */
  upcoming: OrderGroup[]
  done_count: number
}

export interface PlayerOrderUpdate {
  group_by?: OrderGroupBy
  groups?: string[]
  within?: OrderWithin
  blocks?: OrderBlockInput[]
  total?: number | null
  reshuffle?: boolean
}

/** Admin or auctioneer. */
export function getPlayerOrder(auctionId: number): Promise<PlayerOrder> {
  return apiFetch<PlayerOrder>(`/auctions/${auctionId}/player-order`)
}

/** Admin or auctioneer. Applies from the next "Show next player". */
export function updatePlayerOrder(auctionId: number, body: PlayerOrderUpdate): Promise<PlayerOrder> {
  return apiFetch<PlayerOrder>(`/auctions/${auctionId}/player-order`, { method: 'PATCH', body: JSON.stringify(body) })
}
