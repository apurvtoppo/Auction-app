// Mirrors backend/app/schemas/lobby.py and the bidding-settings endpoint. Keep them in step.
import { apiFetch } from './client'
import type { AuctionStatus, LiveState } from './realtime'
import type { AuctionRules } from './setup'

export interface AuctionSummary {
  id: number
  name: string
  status: AuctionStatus
}

/** Every auction anyone logged in may open. */
export function lobbyAuctions(): Promise<AuctionSummary[]> {
  return apiFetch<AuctionSummary[]>('/lobby/auctions')
}

export interface BiddingSettings {
  increment?: number
  timer_enabled?: boolean
  timer_seconds?: number
  late_bid_reset_seconds?: number | null
}

/** Auctioneer or admin: change the increment and timer between players. */
export function updateBiddingSettings(auctionId: number, body: BiddingSettings): Promise<AuctionRules> {
  return apiFetch<AuctionRules>(`/auctions/${auctionId}/bidding-settings`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

/** Admin: switch the "Simulate bidders" bots on or off. */
export function setBots(auctionId: number, enabled: boolean): Promise<LiveState> {
  return apiFetch<LiveState>(`/auctions/${auctionId}/live/bots`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  })
}
