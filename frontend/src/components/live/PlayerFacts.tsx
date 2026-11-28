import type { LivePlayer } from '../../api/realtime'
import { attributeRows, points } from '../../hooks/useLiveAuction'

/** The player's tier, category, base points and extra columns, as plain text. */
export function PlayerFacts({
  player,
  chipClass,
  labelClass,
  valueClass,
  columns = 'grid-cols-2 sm:grid-cols-3',
}: {
  player: LivePlayer
  chipClass: string
  labelClass: string
  valueClass: string
  columns?: string
}) {
  const rows = attributeRows(player)
  return (
    <div>
      <ul className="flex flex-wrap gap-2" aria-label="Player summary">
        {player.tier && <li className={chipClass}>Tier {player.tier}</li>}
        {player.category && <li className={chipClass}>{player.category}</li>}
        <li className={chipClass}>Base {points(player.base_points)}</li>
        {player.status === 'unsold' && <li className={chipClass}>Back from unsold</li>}
      </ul>
      {rows.length > 0 && (
        <dl className={`mt-4 grid gap-x-6 gap-y-2 ${columns}`}>
          {rows.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className={labelClass}>{k}</dt>
              <dd className={`truncate ${valueClass}`} title={v}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
