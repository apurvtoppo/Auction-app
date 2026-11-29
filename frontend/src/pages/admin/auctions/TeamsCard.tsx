import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'

import { errorText } from '../../../api/errors'
import { removeTeamLogo, setTeamLogo } from '../../../api/images'
import { assignCaptain, createTeam, deleteTeam, updateTeam, type AuctionRules, type Team, type TeamInput } from '../../../api/setup'
import type { User } from '../../../api/types'
import { PictureField } from '../../../components/PictureField'
import { ErrorNote } from '../ErrorNote'
import { card, dangerButton, inputClass, labelClass, primaryButton, secondaryButton, selectClass } from '../ui'

const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#ca8a04']

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

/** Admin: every team with its colour, logo, points and owner, plus a form to add one. */
export function TeamsCard({ auction, teams, users }: { auction: AuctionRules; teams: Team[]; users: User[] }) {
  const [adding, setAdding] = useState(false)
  const draft = auction.status === 'draft'
  const bidders = users.filter((u) => u.roles.includes('bidder'))

  return (
    <section className={card} aria-label="Teams">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg font-bold">Teams</h3>
        {draft && !adding && (
          <button type="button" className={`${secondaryButton} px-3 py-1.5 text-sm`} onClick={() => setAdding(true)}>
            + Add team
          </button>
        )}
      </div>
      {bidders.length === 0 && (
        <p className="mt-2 text-sm text-slate-600">
          No users have the Bidder role yet. Add them under Users and roles to give teams an owner.
        </p>
      )}

      {teams.length === 0 && !adding && <p className="mt-3 text-slate-600">No teams yet.</p>}
      <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        {teams.map((t) => (
          <TeamItem key={t.id} auction={auction} team={t} teams={teams} bidders={bidders} />
        ))}
      </ul>
      {adding && (
        <div className="mt-4 rounded-lg border border-dashed border-slate-300 p-4">
          <TeamForm
            auction={auction}
            teams={teams}
            bidders={bidders}
            initial={{ name: '', colour: PALETTE[teams.length % PALETTE.length], logo: '', points_budget: auction.starting_points, owner_user_id: null }}
            submitLabel="Add team"
            onDone={() => setAdding(false)}
          />
        </div>
      )}
    </section>
  )
}

function TeamItem({ auction, team, teams, bidders }: { auction: AuctionRules; team: Team; teams: Team[]; bidders: User[] }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const draft = auction.status === 'draft'
  const ended = auction.status === 'completed'
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['setup', auction.id] })

  const remove = useMutation({ mutationFn: () => deleteTeam(auction.id, team.id), onSuccess: refresh })
  const unassign = useMutation({ mutationFn: (playerId: number) => assignCaptain(auction.id, playerId, null), onSuccess: refresh })

  return (
    <li className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="h-1.5" style={{ backgroundColor: team.colour }} />
      <div className="p-4">
        {editing ? (
          <TeamForm
            auction={auction}
            teams={teams}
            bidders={bidders}
            team={team}
            initial={{ name: team.name, colour: team.colour, logo: team.logo, points_budget: team.points_budget, owner_user_id: team.owner_user_id }}
            submitLabel="Save team"
            onDone={() => setEditing(false)}
          />
        ) : (
          <>
            <div className="flex items-start gap-3">
              {team.logo_url ? (
                <img src={team.logo_url} alt="" aria-hidden="true" className="size-11 shrink-0 rounded-full bg-white object-contain ring-2" style={{ ['--tw-ring-color' as string]: team.colour }} />
              ) : (
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-full text-lg font-bold text-white"
                  style={{ backgroundColor: team.colour }}
                >
                  {team.logo || initials(team.name)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <h4 className="truncate font-semibold text-slate-900">{team.name}</h4>
                <p className="text-sm text-slate-600">{team.owner_name ? `Bidder: ${team.owner_name}` : 'No bidder yet'}</p>
              </div>
              <div className="text-right">
                <p className="font-display text-lg font-extrabold tabular-nums">{team.points_left.toLocaleString()}</p>
                <p className="text-xs text-slate-500">of {team.points_budget.toLocaleString()} pts</p>
              </div>
            </div>
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Squad {team.players.length} / {auction.max_players}
            </p>
            {team.players.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {team.players.map((p) => (
                  <li key={p.id} className="flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-sm text-slate-800">
                    {p.is_captain && <span title="Captain">©</span>}
                    {p.name}
                    {p.tier && <span className="text-xs text-slate-500">({p.tier})</span>}
                    {p.is_captain && draft && (
                      <button
                        type="button"
                        className="rounded-full px-1.5 text-slate-500 hover:bg-slate-200 hover:text-red-700"
                        aria-label={`Unassign ${p.name}`}
                        onClick={() => unassign.mutate(p.id)}
                      >
                        ✕
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(remove.isError || unassign.isError) && (
              <div className="mt-3">
                <ErrorNote>{errorText(remove.error ?? unassign.error)}</ErrorNote>
              </div>
            )}
            {!ended && (
              <div className="mt-4 flex gap-2">
                <button type="button" className={`${secondaryButton} px-3 py-1.5 text-sm`} onClick={() => setEditing(true)}>
                  Edit
                </button>
                {draft && (
                  <button type="button" className={dangerButton} disabled={remove.isPending} onClick={() => remove.mutate()}>
                    Delete
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  )
}

interface FormValues {
  name: string
  colour: string
  logo: string
  points_budget: number
  owner_user_id: number | null
}

function TeamForm({
  auction,
  teams,
  bidders,
  team,
  initial,
  submitLabel,
  onDone,
}: {
  auction: AuctionRules
  teams: Team[]
  bidders: User[]
  team?: Team
  initial: FormValues
  submitLabel: string
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const id = useId()
  const [v, setV] = useState({ ...initial, points: String(initial.points_budget) })
  const [localError, setLocalError] = useState<string | null>(null)
  const draft = auction.status === 'draft'
  // A bidder owns at most one team per auction, so hide bidders who already own another.
  const taken = new Set(teams.filter((t) => t.id !== team?.id).map((t) => t.owner_user_id))
  const choices = bidders.filter((b) => !taken.has(b.id))

  const save = useMutation({
    mutationFn: (body: TeamInput) => (team ? updateTeam(auction.id, team.id, body) : createTeam(auction.id, body)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['setup', auction.id] })
      onDone()
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!v.name.trim()) return setLocalError('Give the team a name.')
    if (!/^\d+$/.test(v.points.trim())) return setLocalError('Points must be a whole number.')
    setLocalError(null)
    const body: TeamInput = { name: v.name.trim(), colour: v.colour, logo: v.logo.trim(), owner_user_id: v.owner_user_id }
    if (draft) body.points_budget = Number(v.points)
    save.mutate(body)
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3" aria-label={team ? `Edit ${team.name}` : 'New team'}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
        <label className="block">
          <span className={labelClass}>Team name</span>
          <input className={`${inputClass} mt-1`} value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </label>
        <label className="block">
          <span className={labelClass}>Emoji logo</span>
          <input className={`${inputClass} mt-1`} value={v.logo} maxLength={8} placeholder="🦁 or LK" onChange={(e) => setV({ ...v, logo: e.target.value })} />
        </label>
      </div>
      {team && (
        <div>
          <span className={labelClass}>Logo picture</span>
          <div className="mt-1">
            <PictureField
              label="logo"
              url={team.logo_url}
              preview="h-14 w-14 rounded-full bg-white object-contain"
              onUpload={(file) => setTeamLogo(auction.id, team.id, file)}
              onRemove={() => removeTeamLogo(auction.id, team.id)}
              onDone={() => void queryClient.invalidateQueries({ queryKey: ['setup', auction.id] })}
            />
          </div>
          <p className="mt-1 text-xs text-slate-500">Shown instead of the emoji. The team's bidder can change it too.</p>
        </div>
      )}
      <fieldset>
        <legend className={labelClass}>Colour</legend>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              aria-pressed={v.colour === c}
              className={`size-7 rounded-full ring-offset-2 ${v.colour === c ? 'ring-2 ring-slate-900' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => setV({ ...v, colour: c })}
            />
          ))}
          <input type="color" aria-label="Custom colour" className="h-7 w-10 cursor-pointer rounded border border-slate-300" value={v.colour} onChange={(e) => setV({ ...v, colour: e.target.value })} />
        </div>
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Points</span>
          <input className={`${inputClass} mt-1`} inputMode="numeric" value={v.points} disabled={!draft} onChange={(e) => setV({ ...v, points: e.target.value })} />
        </label>
        <label className="block" htmlFor={`${id}-owner`}>
          <span className={labelClass}>Bidder (owner)</span>
          <select
            id={`${id}-owner`}
            className={`${selectClass} mt-1`}
            value={v.owner_user_id ?? ''}
            onChange={(e) => setV({ ...v, owner_user_id: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">No bidder</option>
            {choices.map((b) => (
              <option key={b.id} value={b.id}>
                {b.display_name} ({b.username})
              </option>
            ))}
          </select>
        </label>
      </div>
      {localError && <ErrorNote>{localError}</ErrorNote>}
      {save.isError && <ErrorNote>{errorText(save.error)}</ErrorNote>}
      <div className="flex gap-2">
        <button type="submit" className={primaryButton} disabled={save.isPending}>
          {save.isPending ? 'Saving…' : submitLabel}
        </button>
        <button type="button" className={secondaryButton} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
