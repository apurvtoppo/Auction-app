// Mirrors backend/app/schemas/results.py. Keep the two in step.
import { apiFetch, apiFetchBlob } from './client'
import type { AuctionStatus } from './realtime'

export type PlayerOutcome = 'sold' | 'captain' | 'unsold' | 'not_auctioned'

export interface ResultPlayer {
  id: number
  position: number
  name: string
  category: string
  tier: string
  base_points: number
  outcome: PlayerOutcome
  photo_url?: string | null
  team_id: number | null
  team_name: string | null
  /** Price paid; 0 for captains, null if not drafted. */
  points: number | null
}

export interface ResultTeam {
  id: number
  name: string
  colour: string
  logo: string
  logo_url?: string | null
  owner_name: string | null
  points_budget: number
  points_spent: number
  points_left: number
  /** Captains first, then by price paid. */
  players: ResultPlayer[]
  player_count: number
  tier_counts: Record<string, number>
  below_minimum: boolean
  players_short: number
}

export interface AuctionResults {
  auction_id: number
  name: string
  status: AuctionStatus
  /** True once the auction has ended. */
  final: boolean
  min_players: number
  max_players: number
  teams: ResultTeam[]
  unsold: ResultPlayer[]
  not_auctioned: ResultPlayer[]
  totals: {
    players: number
    sold: number
    captains: number
    unsold: number
    not_auctioned: number
    points_spent: number
    top_buy: ResultPlayer | null
  }
}

export type ExportFormat = 'xlsx' | 'csv'

export function auctionResults(auctionId: number): Promise<AuctionResults> {
  return apiFetch<AuctionResults>(`/auctions/${auctionId}/results`)
}

export function exportResults(auctionId: number, format: ExportFormat): Promise<Blob> {
  return apiFetchBlob(`/auctions/${auctionId}/results/export?format=${format}`)
}

/** The same file name the server suggests, e.g. `summer-cup-results.xlsx`. */
export function exportFileName(name: string, format: ExportFormat): string {
  const slug =
    name
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 60) || 'auction'
  return `${slug}-results.${format}`
}
