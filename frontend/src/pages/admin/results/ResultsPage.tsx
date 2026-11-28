import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'

import { errorText } from '../../../api/errors'
import { listAuctions } from '../../../api/imports'
import {
  auctionResults,
  exportFileName,
  exportResults,
  type AuctionResults,
  type ExportFormat,
  type ResultPlayer,
  type ResultTeam,
} from '../../../api/results'
import { TeamBadge } from '../../../components/live/TeamPanel'
import { parseAuctionId, points } from '../../../hooks/useLiveAuction'
import { ErrorNote } from '../ErrorNote'
import { StatusBadge } from '../StatusBadge'
import { card, primaryButton, secondaryButton } from '../ui'

/** /admin/results: pick an auction. */
export function ResultsLobby() {
  const auctions = useQuery({ queryKey: ['auctions'], queryFn: listAuctions })
  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold">Results</h2>
        <p className="mt-1 text-slate-600">Every team’s squad with the price paid, and the file to download.</p>
      </header>
      <section className={card} aria-label="Auctions">
        {auctions.isPending && <p className="text-slate-600">Loading auctions…</p>}
        {auctions.isError && <ErrorNote>{errorText(auctions.error)}</ErrorNote>}
        {auctions.data?.length === 0 && <p className="text-slate-600">No auctions yet.</p>}
        <ul className="divide-y divide-slate-100">
          {auctions.data?.map((a) => (
            <li key={a.id}>
              <Link to={`/admin/results/${a.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                <span className="font-semibold text-slate-900">{a.name}</span>
                <span className="flex items-center gap-3 text-sm text-indigo-700">
                  <StatusBadge status={a.status} />
                  Results →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** /admin/results/:auctionId: squads, prices, unsold players and the Excel/CSV export. */
export function ResultsPage() {
  const auctionId = parseAuctionId(useParams().auctionId)
  const results = useQuery({
    queryKey: ['results', auctionId],
    queryFn: () => auctionResults(auctionId as number),
    enabled: auctionId !== null,
    // A live auction keeps changing; an ended one doesn't.
    refetchInterval: (q) => (q.state.data && !q.state.data.final ? 5000 : false),
  })
  if (auctionId === null) return <ErrorNote>That auction link isn’t valid.</ErrorNote>
  if (results.isPending) return <p className="text-slate-600">Loading results…</p>
  if (results.isError) return <ErrorNote>{errorText(results.error)}</ErrorNote>
  return <Results r={results.data} />
}

function Results({ r }: { r: AuctionResults }) {
  const top = r.totals.top_buy
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-slate-500">
            <Link to="/admin/results" className="hover:underline">
              Results
            </Link>{' '}
            /
          </p>
          <h2 className="flex flex-wrap items-center gap-3 font-display text-2xl font-extrabold">
            {r.name} <StatusBadge status={r.status} />
          </h2>
          <p className="mt-1 text-slate-600">
            {r.final ? 'Final results.' : 'The auction hasn’t ended, so these are the results so far.'}
          </p>
        </div>
        <ExportButtons r={r} />
      </header>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Players sold" value={`${r.totals.sold}`} note={r.totals.captains ? `+ ${r.totals.captains} captains` : undefined} />
        <Stat label="Unsold" value={`${r.totals.unsold}`} note={r.totals.not_auctioned ? `${r.totals.not_auctioned} never up` : undefined} />
        <Stat label="Points spent" value={points(r.totals.points_spent)} />
        <Stat label="Top buy" value={top ? points(top.points ?? 0) : '—'} note={top ? `${top.name} · ${top.team_name}` : undefined} />
      </dl>

      {r.teams.length === 0 ? (
        <p className={card}>This auction has no teams.</p>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {r.teams.map((t) => (
            <TeamCard key={t.id} team={t} r={r} />
          ))}
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <PlayerList title="Unsold" empty="Nobody went unsold." players={r.unsold} />
        {r.not_auctioned.length > 0 && <PlayerList title="Never put up" empty="" players={r.not_auctioned} />}
      </div>
    </div>
  )
}

function ExportButtons({ r }: { r: AuctionResults }) {
  const download = useMutation({
    mutationFn: (format: ExportFormat) => exportResults(r.auction_id, format),
    onSuccess: (blob, format) => {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = exportFileName(r.name, format)
      a.click()
      URL.revokeObjectURL(url)
    },
  })
  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryButton} disabled={download.isPending} onClick={() => download.mutate('xlsx')}>
          ⬇ Excel (.xlsx)
        </button>
        <button type="button" className={secondaryButton} disabled={download.isPending} onClick={() => download.mutate('csv')}>
          ⬇ CSV
        </button>
      </div>
      <p className="text-xs text-slate-500">Players, buying team, final points, unsold list and points left.</p>
      {download.isError && <ErrorNote>{errorText(download.error)}</ErrorNote>}
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3 shadow-sm">
      <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-slate-900">{value}</dd>
      {note && <dd className="truncate text-sm text-slate-600">{note}</dd>}
    </div>
  )
}

function TeamCard({ team: t, r }: { team: ResultTeam; r: AuctionResults }) {
  const spentShare = t.points_budget > 0 ? Math.min(100, (t.points_spent / t.points_budget) * 100) : 0
  return (
    <section aria-label={t.name} className={`${card} flex flex-col gap-4`}>
      <div className="flex items-center gap-3">
        <TeamBadge team={t} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-xl font-extrabold text-slate-900">{t.name}</h3>
          <p className="text-sm text-slate-600">
            {t.owner_name ?? 'No owner'} · {t.player_count}/{r.max_players} players
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-2xl font-extrabold tabular-nums text-slate-900">{points(t.points_left)}</p>
          <p className="text-xs text-slate-500">points left</p>
        </div>
      </div>

      <div>
        <div className="flex justify-between text-xs text-slate-600">
          <span>Spent {points(t.points_spent)}</span>
          <span>of {points(t.points_budget)}</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <div className="h-full rounded-full" style={{ width: `${spentShare}%`, backgroundColor: t.colour }} />
        </div>
      </div>

      {t.below_minimum && (
        <p role="note" className={`rounded-lg px-3 py-2 text-sm font-medium ${r.final ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
          {r.final ? '⚠ Below the minimum squad: ' : 'Not at the minimum squad yet: '}
          {t.players_short} more {t.players_short === 1 ? 'player' : 'players'} needed for {r.min_players}.
        </p>
      )}

      {t.players.length === 0 ? (
        <p className="text-sm text-slate-500">No players yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Player</th>
              <th className="py-1.5 pr-3 font-medium">Tier</th>
              <th className="py-1.5 text-right font-medium">Price paid</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {t.players.map((p) => (
              <tr key={p.id}>
                <td className="py-1.5 pr-3">
                  <span className="font-medium text-slate-900">{p.name}</span>
                  {p.category && <span className="ml-2 text-slate-500">{p.category}</span>}
                </td>
                <td className="py-1.5 pr-3 text-slate-700">{p.tier || '—'}</td>
                <td className="py-1.5 text-right font-semibold tabular-nums text-slate-900">
                  {p.outcome === 'captain' ? <span className="font-medium text-indigo-700">Captain · 0</span> : points(p.points ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
          {Object.keys(t.tier_counts).length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3} className="pt-2 text-xs text-slate-500">
                  {Object.entries(t.tier_counts)
                    .map(([tier, n]) => `Tier ${tier}: ${n}`)
                    .join(' · ')}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </section>
  )
}

function PlayerList({ title, empty, players }: { title: string; empty: string; players: ResultPlayer[] }) {
  return (
    <section aria-label={title} className={card}>
      <h3 className="font-display text-lg font-extrabold">
        {title} <span className="font-sans text-base font-medium text-slate-500">({players.length})</span>
      </h3>
      {players.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {players.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate">
                <span className="font-medium text-slate-900">{p.name}</span>
                {p.tier && <span className="ml-2 text-slate-500">Tier {p.tier}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-slate-600">base {points(p.base_points)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
