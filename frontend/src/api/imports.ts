// Mirrors backend/app/schemas/auction.py. Keep the two in step.
import { apiFetch, apiFetchBlob } from './client'

export type AuctionStatus = 'draft' | 'live' | 'paused' | 'completed'
export type ImportMode = 'append' | 'replace'

export interface Auction {
  id: number
  name: string
  status: AuctionStatus
  tier_limits: Record<string, number>
}

export const MAPPING_FIELDS = ['name', 'base_points', 'category', 'tier', 'captain'] as const
export type MappingField = (typeof MAPPING_FIELDS)[number]

export interface ColumnMapping {
  name: string
  base_points: string
  category: string | null
  tier: string | null
  captain: string | null
  /** Columns kept as player attributes. */
  extras: string[]
}

export interface ImportPreview {
  import_id: string
  filename: string
  columns: string[]
  total_rows: number
  preview: Record<string, string>[]
  suggested_mapping: Record<MappingField, string | null>
}

export interface RowIssue {
  row: number
  name: string
  status: 'error' | 'duplicate' | 'warning'
  messages: string[]
  duplicate_of: number | null
}

export interface ValidationReport {
  import_id: string
  mode: ImportMode
  total_rows: number
  valid_rows: number
  error_rows: number
  duplicate_rows: number
  warning_rows: number
  captains: number
  tiers_found: string[]
  issues: RowIssue[]
}

export interface ImportResult {
  auction_id: number
  mode: ImportMode
  imported: number
  skipped_errors: number
  skipped_duplicates: number
  total_players: number
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
export const ACCEPTED_EXTENSIONS = ['.xlsx', '.csv']

export function listAuctions(): Promise<Auction[]> {
  return apiFetch<Auction[]>('/auctions')
}

export function createAuction(name: string): Promise<Auction> {
  return apiFetch<Auction>('/auctions', { method: 'POST', body: JSON.stringify({ name }) })
}

/** Admin: delete a draft or finished auction with everything in it. */
export function deleteAuction(auctionId: number): Promise<void> {
  return apiFetch<void>(`/auctions/${auctionId}`, { method: 'DELETE' })
}

export function downloadTemplate(): Promise<Blob> {
  return apiFetchBlob('/imports/template')
}

export function uploadFile(auctionId: number, file: File): Promise<ImportPreview> {
  const form = new FormData()
  form.append('file', file)
  return apiFetch<ImportPreview>(`/auctions/${auctionId}/imports`, { method: 'POST', body: form })
}

export function validateImport(
  auctionId: number,
  importId: string,
  mapping: ColumnMapping,
  mode: ImportMode,
): Promise<ValidationReport> {
  return apiFetch<ValidationReport>(`/auctions/${auctionId}/imports/${importId}/validate`, {
    method: 'POST',
    body: JSON.stringify({ mapping, mode }),
  })
}

export function confirmImport(
  auctionId: number,
  importId: string,
  mapping: ColumnMapping,
  mode: ImportMode,
  keepDuplicateRows: number[],
): Promise<ImportResult> {
  return apiFetch<ImportResult>(`/auctions/${auctionId}/imports/${importId}/confirm`, {
    method: 'POST',
    body: JSON.stringify({ mapping, mode, keep_duplicate_rows: keepDuplicateRows }),
  })
}

/** Check type and size in the browser before uploading. The server checks again. */
export function checkFileLocally(file: File): string | null {
  const lower = file.name.toLowerCase()
  if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return 'Please choose an .xlsx or .csv file.'
  }
  if (file.size > MAX_UPLOAD_BYTES) return 'The file is larger than 5 MB.'
  if (file.size === 0) return 'The file is empty.'
  return null
}
