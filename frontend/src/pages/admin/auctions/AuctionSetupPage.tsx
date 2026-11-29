import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'

import { errorText } from '../../../api/errors'
import { getSetup } from '../../../api/setup'
import { listUsers } from '../../../api/users'
import { ErrorNote } from '../ErrorNote'
import { StatusBadge } from '../StatusBadge'
import { PlayerOrderCard } from '../../../components/live/PlayerOrderCard'
import { CaptainsCard } from './CaptainsCard'
import { ReadinessCard } from './ReadinessCard'
import { RulesCard } from './RulesCard'
import { TeamsCard } from './TeamsCard'

/** Admin: one page with the auction's rules, teams, points, owners and captains. */
export function AuctionSetupPage() {
  const auctionId = Number(useParams().auctionId)
  const setup = useQuery({ queryKey: ['setup', auctionId], queryFn: () => getSetup(auctionId) })
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers })

  if (setup.isPending) return <p className="text-slate-600">Loading auction…</p>
  if (setup.isError) return <ErrorNote>{errorText(setup.error)}</ErrorNote>

  const data = setup.data
  const draft = data.auction.status === 'draft'

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/admin/auctions" className="text-sm font-medium text-indigo-700 hover:underline">
            ← All auctions
          </Link>
          <h2 className="mt-1 flex items-center gap-3 font-display text-2xl font-extrabold">
            {data.auction.name}
            <StatusBadge status={data.auction.status} />
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {data.player_count} players ({data.captain_count} captains) · {data.teams.length} teams
          </p>
        </div>
        <Link to="/admin/import" className="text-sm font-semibold text-indigo-700 hover:underline">
          Import players
        </Link>
      </header>

      {!draft && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          This auction has started. Points, squad limits, tiers, new teams and captains are locked. The increment,
          timer, theme, team names, colours and owners can still change.
        </p>
      )}

      <ReadinessCard checks={data.checks} ready={data.ready} draft={draft} />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <RulesCard auction={data.auction} hasTeams={data.teams.length > 0} />
        <div className="space-y-5">
          <TeamsCard auction={data.auction} teams={data.teams} users={users.data ?? []} />
          <CaptainsCard auction={data.auction} teams={data.teams} captains={data.unassigned_captains} />
          {data.auction.status !== 'completed' && <PlayerOrderCard auctionId={auctionId} skin="panel" refreshKey={String(data.player_count)} />}
        </div>
      </div>
    </div>
  )
}
