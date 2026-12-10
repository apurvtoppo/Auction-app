import { useEffect, useRef, useState } from 'react'

import { points } from '../../hooks/useLiveAuction'
import { SKINS, type SkinName } from './skins'

/** What the details pop-up shows. Fits both a live player and a player-list entry. */
export interface PlayerDetails {
  name: string
  position?: number
  photo_url?: string | null
  tier: string
  category: string
  base_points: number
  is_captain: boolean
  attributes: Record<string, unknown>
}

// Opaque versions of each skin's panel colour, so the pop-up reads well over any screen.
const DIALOG_BG: Record<SkinName, string> = {
  stage: 'bg-zinc-900 border border-zinc-700',
  bidder: 'bg-white',
  broadcast: 'bg-indigo-950 border border-white/15',
  panel: 'bg-white',
}

/** Extra columns as text, skipping blanks. Values are data; React escapes them. */
function extraRows(attributes: Record<string, unknown>): [string, string][] {
  return Object.entries(attributes)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => [k, String(v)])
}

/**
 * A pop-up with everything known about a player (SPEC.md section 6): photo, tier, position,
 * base points, captain flag, status and every extra column, with nothing cut short.
 * Escape, the Close button or a click outside closes it.
 */
export function PlayerDetailsDialog({
  player,
  skin,
  status,
  onClose,
}: {
  player: PlayerDetails
  skin: SkinName
  /** Where the player stands, e.g. "On stage now" or "Sold to Lions for 140". */
  status?: string
  onClose: () => void
}) {
  const s = SKINS[skin]
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const facts: [string, string][] = [
    ['Position / category', player.category || '-'],
    ['Tier', player.tier || '-'],
    ['Base points', points(player.base_points)],
    ['Captain', player.is_captain ? 'Yes' : 'No'],
  ]
  if (status) facts.push(['Status', status])
  if (player.position !== undefined) facts.push(['List number', `#${player.position}`])
  const rows = extraRows(player.attributes)

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="player-details-title" className={`${DIALOG_BG[skin]} max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 shadow-2xl`}>
        <div className="flex items-start gap-5">
          {player.photo_url ? (
            <img src={player.photo_url} alt={`Photo of ${player.name}`} className="h-32 w-32 shrink-0 rounded-2xl bg-black/10 object-cover object-top sm:h-40 sm:w-40" />
          ) : (
            <span aria-hidden className={`grid h-32 w-32 shrink-0 place-items-center rounded-2xl font-display text-5xl font-extrabold sm:h-40 sm:w-40 ${s.chip}`}>
              {player.name.trim().charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className={`text-xs font-semibold uppercase tracking-[0.25em] ${s.muted}`}>Player details</p>
            <h2 id="player-details-title" className={`mt-1 break-words font-display text-3xl font-extrabold sm:text-4xl ${s.heading}`}>
              {player.name}
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {player.tier && <li className={`rounded-full px-3 py-1 text-sm font-semibold ${s.chip}`}>Tier {player.tier}</li>}
              {player.category && <li className={`rounded-full px-3 py-1 text-sm font-semibold ${s.chip}`}>{player.category}</li>}
              {player.is_captain && <li className={`rounded-full px-3 py-1 text-sm font-semibold ${s.chip}`}>Captain</li>}
            </ul>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ${s.ghostButton}`}>
            Close
          </button>
        </div>
        <dl className="mt-6 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {[...facts, ...rows].map(([k, v]) => (
            <div key={k} className={`border-b pb-2 ${s.row}`}>
              <dt className={`text-xs uppercase tracking-wider ${s.muted}`}>{k}</dt>
              <dd className={`break-words text-lg font-semibold ${s.heading}`}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

/** A "View details" button that opens the pop-up. */
export function PlayerDetailsButton({
  player,
  skin,
  status,
  className,
  label = 'View full details',
}: {
  player: PlayerDetails
  skin: SkinName
  status?: string
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={className ?? `rounded-full px-3 py-1 text-sm font-semibold underline-offset-2 hover:underline ${SKINS[skin].ghostButton}`}>
        {label}
      </button>
      {open && <PlayerDetailsDialog player={player} skin={skin} status={status} onClose={() => setOpen(false)} />}
    </>
  )
}
