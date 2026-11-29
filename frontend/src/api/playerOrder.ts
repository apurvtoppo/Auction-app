// Mirrors PlayerOrderOut / PlayerOrderUpdate in backend/app/schemas/auction.py.
import { apiFetch } from './client'
import type { PlayerStatus } from './players'

export type OrderGroupBy = 'none' | 'tier' | 'category'
export type OrderWithin = 'entry' | 'random'

export interface OrderGroup {
  /** "" for players with no tier or category. */
  name: string
  players: { id: number; name: string; tier: string; category: string; base_points: number; status: PlayerStatus }[]
}

export interface PlayerOrder {
  group_by: OrderGroupBy
  groups: string[]
  within: OrderWithin
  /** First-round players still to come, grouped, in the order they will come up. */
  upcoming: OrderGroup[]
  done_count: number
}

export interface PlayerOrderUpdate {
  group_by?: OrderGroupBy
  groups?: string[]
  within?: OrderWithin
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
