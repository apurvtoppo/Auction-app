import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'

import { errorText } from '../../api/errors'
import { myTeams, renameMyTeam, type Team } from '../../api/setup'
import { RoleShell } from '../../components/RoleShell'

/** Mobile-first bidding view. For now: your team, its points, and renaming it. */
export function BidderHome() {
  const teams = useQuery({ queryKey: ['my-teams'], queryFn: myTeams })

  return (
    <RoleShell title="My team" className="bg-emerald-50 text-emerald-950" barClassName="bg-emerald-700 text-white">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {teams.isPending && <p className="text-emerald-800">Loading your team…</p>}
        {teams.isError && (
          <p role="alert" className="rounded-xl bg-white p-4 text-red-800">
            {errorText(teams.error)}
          </p>
        )}
        {teams.data?.length === 0 && (
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <p className="text-emerald-900">You don't own a team yet. Ask the admin to link you to one.</p>
          </div>
        )}
        {teams.data?.map((t) => <MyTeamCard key={t.id} team={t} />)}
        <button
          type="button"
          disabled
          className="w-full rounded-2xl bg-emerald-200 py-6 font-display text-3xl font-extrabold text-emerald-900"
        >
          Bid
        </button>
        <p className="text-center text-sm text-emerald-800">Bidding opens when the auctioneer presses Start bid.</p>
      </div>
    </RoleShell>
  )
}

function MyTeamCard({ team }: { team: Team }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(team.name)
  const rename = useMutation({
    mutationFn: () => renameMyTeam(team.id, name.trim()),
    onSuccess: () => {
      setEditing(false)
      void queryClient.invalidateQueries({ queryKey: ['my-teams'] })
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (name.trim()) rename.mutate()
  }

  return (
    <section className="overflow-hidden rounded-2xl bg-white shadow-sm" aria-label="Your team">
      <div className="h-2" style={{ backgroundColor: team.colour }} />
      <div className="p-5">
        {editing ? (
          <form onSubmit={onSubmit} className="space-y-3">
            <label className="block text-sm font-medium text-emerald-900">
              Team name
              <input
                className="mt-1 w-full rounded-xl border border-emerald-300 px-3 py-3 text-lg outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30"
                value={name}
                maxLength={80}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {rename.isError && (
              <p role="alert" className="text-sm font-medium text-red-800">
                {errorText(rename.error)}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" disabled={!name.trim() || rename.isPending} className="flex-1 rounded-xl bg-emerald-700 py-3 font-semibold text-white disabled:opacity-50">
                {rename.isPending ? 'Saving…' : 'Save name'}
              </button>
              <button type="button" className="rounded-xl border border-emerald-300 px-4 py-3 font-semibold text-emerald-900" onClick={() => (setName(team.name), setEditing(false))}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate font-display text-2xl font-extrabold">
                {team.logo && <span className="mr-2">{team.logo}</span>}
                {team.name}
              </h2>
              <button type="button" className="mt-1 text-sm font-semibold text-emerald-700 underline-offset-4 hover:underline" onClick={() => setEditing(true)}>
                Rename team
              </button>
            </div>
            <div className="text-right">
              <p className="font-display text-3xl font-extrabold tabular-nums">{team.points_left.toLocaleString()}</p>
              <p className="text-xs text-emerald-800">points left</p>
            </div>
          </div>
        )}
        {team.players.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-1.5 text-sm">
            {team.players.map((p) => (
              <li key={p.id} className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-900">
                {p.is_captain && '© '}
                {p.name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
