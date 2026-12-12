import { useMemo, useState, type ReactNode } from 'react'

import type { PlayerEntry, PlayerStatus } from '../../api/players'
import { points } from '../../hooks/useLiveAuction'
import { PlayerDetailsButton } from '../live/PlayerDetailsDialog'
import { SKINS, type SkinName } from '../live/skins'

type Filter = 'all' | PlayerStatus

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'available', label: 'Not yet up' },
  { id: 'sold', label: 'Sold' },
  { id: 'unsold', label: 'Unsold' },
]

/** Where a player stands, in words: "Sold to Lions for 140", "Captain of Lions", ... */
function statusText(p: PlayerEntry): string {
  switch (p.status) {
    case 'available':
      return p.left_out ? 'Not in this auction' : 'Not yet up'
    case 'in_play':
      return 'On stage now'
    case 'unsold':
      return 'Unsold'
    case 'sold':
      if (p.is_captain && p.sold_points === 0) return `Captain of ${p.sold_team_name ?? 'a team'}`
      return `Sold to ${p.sold_team_name ?? 'a team'} for ${points(p.sold_points ?? 0)}`
  }
}

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${tail}`
}

function matches(p: PlayerEntry, filter: Filter, query: string): boolean {
  if (filter !== 'all' && p.status !== filter && !(filter === 'available' && p.status === 'in_play')) return false
  if (!query) return true
  const haystack = [p.name, p.category, p.tier, p.sold_team_name ?? '', ...Object.values(p.attributes).map(String)]
  return haystack.some((v) => v.toLowerCase().includes(query))
}

/**
 * Every player in an auction, with a search box and status filter. Read-only by itself; the
 * admin page passes `actions` and `extra` to edit players in place. Cell values are rendered
 * as text only (React escapes them), never as HTML.
 */
export function PlayerTable({
  players,
  skin,
  actions,
  extra,
}: {
  players: PlayerEntry[]
  skin: SkinName
  actions?: (p: PlayerEntry) => ReactNode
  extra?: (p: PlayerEntry) => ReactNode
}) {
  const s = SKINS[skin]
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const shown = useMemo(() => players.filter((p) => matches(p, filter, query)), [players, filter, query])
  const count = (f: Filter) => players.filter((p) => matches(p, f, '')).length

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          aria-label="Search players"
          placeholder="Search name, tier, team…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`w-full rounded-lg border px-3 py-2 text-sm outline-none sm:max-w-xs ${s.input}`}
        />
        <div role="group" aria-label="Filter players" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === f.id ? s.button : `${s.chip} opacity-90 hover:opacity-100`}`}
            >
              {f.label} <span className="tabular-nums opacity-75">{count(f.id)}</span>
            </button>
          ))}
        </div>
      </div>

      {players.some((p) => p.order_no) && (
        <p className={`text-xs ${s.muted}`}>Listed in play order: #1 comes up first.</p>
      )}
      {players.length === 0 && <p className={s.muted}>No players yet. The admin adds or imports them.</p>}
      {players.length > 0 && shown.length === 0 && <p className={s.muted}>No players match.</p>}

      <ul className={`divide-y ${s.row}`} aria-label="Players">
        {shown.map((p) => (
          <li key={p.id} className={`py-2.5 ${s.row}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={`w-8 shrink-0 text-right text-xs font-semibold tabular-nums ${s.muted}`}
                title={p.order_no ? `Comes up ${ordinal(p.order_no)}` : p.is_captain ? 'Captain, not auctioned' : 'Not in this auction'}
              >
                {p.order_no ? `#${p.order_no}` : '–'}
              </span>
              {p.photo_url ? (
                <img src={p.photo_url} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-full bg-black/10 object-cover object-top" />
              ) : (
                <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold ${s.chip}`}>
                  {p.name.trim().charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-[10rem] flex-1">
                <p className={`break-words font-semibold ${s.heading}`}>
                  <PlayerDetailsButton
                    player={p}
                    skin={skin}
                    status={statusText(p)}
                    label={p.name}
                    className="text-left font-semibold underline decoration-current/30 underline-offset-4 hover:decoration-current"
                  />
                  {p.is_captain && (
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-bold ${s.chip}`} title="Captain">
                      C
                    </span>
                  )}
                </p>
                <p className={`text-sm ${s.muted}`}>
                  {[p.tier && `Tier ${p.tier}`, p.category, `Base ${points(p.base_points)}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.status === 'sold' ? s.button : s.chip} ${p.left_out ? 'line-through decoration-current/50' : ''}`}
                data-status={p.status}
              >
                {statusText(p)}
              </span>
              {actions && <div className="flex shrink-0 gap-1">{actions(p)}</div>}
            </div>
            {extra?.(p)}
          </li>
        ))}
      </ul>
    </div>
  )
}
