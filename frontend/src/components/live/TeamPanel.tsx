import type { Team } from '../../api/setup'
import { points } from '../../hooks/useLiveAuction'
import { SKINS, type SkinName } from './skins'

/**
 * Every team's points left and squad, with the points paid for each player (SPEC.md section 6).
 */
export function TeamPanel({
  teams,
  maxPlayers,
  skin,
  highlightTeamId,
  layout = 'list',
  title = 'Teams',
}: {
  teams: Team[]
  maxPlayers: number
  skin: SkinName
  highlightTeamId?: number | null
  layout?: 'list' | 'grid'
  title?: string
}) {
  const s = SKINS[skin]
  const ordered = [...teams].sort((a, b) => b.points_left - a.points_left)
  return (
    <section aria-label={title} className={`${s.panel} p-4`}>
      <h2 className={`font-display text-lg font-extrabold ${s.heading}`}>{title}</h2>
      {teams.length === 0 && <p className={`mt-2 text-sm ${s.muted}`}>No teams yet.</p>}
      <ul className={layout === 'grid' ? 'mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'mt-3 space-y-3'}>
        {ordered.map((team) => (
          <li
            key={team.id}
            className={`overflow-hidden rounded-xl border ${s.row} ${highlightTeamId === team.id ? s.highlight : ''}`}
          >
            <div className="h-1.5" style={{ backgroundColor: team.colour }} />
            <div className="p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <TeamBadge team={team} />
                  <div className="min-w-0">
                    <p className={`truncate font-semibold ${s.heading}`}>{team.name}</p>
                    <p className={`truncate text-xs ${s.muted}`}>
                      {team.owner_name ?? 'No owner'} · {team.players.length}/{maxPlayers} players
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`font-display text-xl font-extrabold tabular-nums ${s.heading}`}>
                    {points(team.points_left)}
                  </p>
                  <p className={`text-xs ${s.muted}`}>of {points(team.points_budget)} left</p>
                </div>
              </div>
              {team.players.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-1.5 text-xs" aria-label={`${team.name} squad`}>
                  {team.players.map((p) => (
                    <li key={p.id} className={`rounded-full px-2 py-0.5 ${s.chip}`}>
                      {p.is_captain && <span title="Captain">© </span>}
                      {p.name}
                      {p.tier && <span className="opacity-75"> · {p.tier}</span>}
                      <span className="font-semibold tabular-nums"> · {p.is_captain ? 'captain' : points(p.points)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-2 text-xs ${s.muted}`}>No players yet.</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The team's emoji or initials on its colour. */
export function TeamBadge({
  team,
  size = 'md',
}: {
  team: Pick<Team, 'name' | 'logo' | 'colour'> & { logo_url?: string | null }
  size?: 'md' | 'lg'
}) {
  const initials = team.name
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase()
  const box = size === 'lg' ? 'h-14 w-14 text-2xl' : 'h-9 w-9 text-sm'
  if (team.logo_url) {
    return (
      <img
        src={team.logo_url}
        alt=""
        aria-hidden
        className={`inline-block shrink-0 rounded-lg bg-white object-contain p-0.5 ring-2 ${box}`}
        style={{ ['--tw-ring-color' as string]: team.colour }}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-lg font-bold text-white ${box}`}
      style={{ backgroundColor: team.colour, textShadow: '0 1px 2px rgb(0 0 0 / 0.6)' }}
    >
      {team.logo || initials}
    </span>
  )
}
