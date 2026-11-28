import type { LiveBid } from '../../api/realtime'
import type { Team } from '../../api/setup'
import { points } from '../../hooks/useLiveAuction'

/** Bids on the player on stage, newest first. */
export function BidFeed({
  bids,
  teams,
  rowClass,
  mutedClass,
  limit = 8,
}: {
  bids: LiveBid[]
  teams: Team[]
  rowClass: string
  mutedClass: string
  limit?: number
}) {
  const colour = new Map(teams.map((t) => [t.id, t.colour]))
  if (bids.length === 0) return <p className={mutedClass}>No bids yet.</p>
  return (
    <ol className="space-y-1.5" aria-label="Bids">
      {bids.slice(0, limit).map((b, i) => (
        <li key={b.id} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 ${rowClass} ${i === 0 ? 'font-bold' : 'opacity-80'}`}>
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: colour.get(b.team_id) ?? '#888' }} aria-hidden />
            <span className="truncate">{b.team_name}</span>
          </span>
          <span className="tabular-nums">{points(b.amount)}</span>
        </li>
      ))}
    </ol>
  )
}
