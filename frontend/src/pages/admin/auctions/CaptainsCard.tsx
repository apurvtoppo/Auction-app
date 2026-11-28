import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { errorText } from '../../../api/errors'
import { assignCaptain, type AuctionRules, type SetupPlayer, type Team } from '../../../api/setup'
import { ErrorNote } from '../ErrorNote'
import { card, primaryButton, selectClass } from '../ui'

/** Admin: put each captain in a team at 0 points before the auction starts (SPEC.md 4.3). */
export function CaptainsCard({ auction, teams, captains }: { auction: AuctionRules; teams: Team[]; captains: SetupPlayer[] }) {
  if (auction.status !== 'draft' || captains.length === 0) return null
  return (
    <section className={card} aria-label="Captains">
      <h3 className="font-display text-lg font-bold">Captains to assign</h3>
      <p className="mt-1 text-sm text-slate-600">
        Captains aren't auctioned. Each joins a team at 0 points and counts towards its squad and tier limits.
      </p>
      {teams.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">Add teams first.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {captains.map((c) => (
            <CaptainRow key={c.id} auctionId={auction.id} captain={c} teams={teams} />
          ))}
        </ul>
      )}
    </section>
  )
}

function CaptainRow({ auctionId, captain, teams }: { auctionId: number; captain: SetupPlayer; teams: Team[] }) {
  const queryClient = useQueryClient()
  const [teamId, setTeamId] = useState('')
  const assign = useMutation({
    mutationFn: () => assignCaptain(auctionId, captain.id, Number(teamId)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['setup', auctionId] }),
  })
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-medium text-slate-900">
          {captain.name}
          {captain.tier && <span className="ml-1 text-sm text-slate-500">(tier {captain.tier})</span>}
        </span>
        <select aria-label={`Team for ${captain.name}`} className={`${selectClass} w-auto`} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Choose a team</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button type="button" className={`${primaryButton} px-3 py-2 text-sm`} disabled={!teamId || assign.isPending} onClick={() => assign.mutate()}>
          Assign
        </button>
      </div>
      {assign.isError && (
        <div className="mt-2">
          <ErrorNote>{errorText(assign.error)}</ErrorNote>
        </div>
      )}
    </li>
  )
}
