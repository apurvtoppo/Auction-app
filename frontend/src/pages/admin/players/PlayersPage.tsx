import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'

import { errorText } from '../../../api/errors'
import { listAuctions, type Auction } from '../../../api/imports'
import {
  addPlayer,
  deletePlayer,
  playerList,
  updatePlayer,
  type PlayerEntry,
  type PlayerInput,
} from '../../../api/players'
import { IMAGE_ACCEPT, pictureProblem, removePlayerPhoto, setPlayerPhoto } from '../../../api/images'
import { PictureField } from '../../../components/PictureField'
import { PlayerTable } from '../../../components/players/PlayerTable'
import { ErrorNote } from '../ErrorNote'
import { StatusBadge } from '../StatusBadge'
import { card, inputClass, labelClass, primaryButton, secondaryButton, selectClass } from '../ui'

/** /admin/players: pick an auction. With one auction, open it straight away. */
export function PlayersLobby() {
  const auctions = useQuery({ queryKey: ['auctions'], queryFn: listAuctions })
  if (auctions.data?.length === 1) return <Navigate to={`/admin/players/${auctions.data[0].id}`} replace />
  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold">Players</h2>
        <p className="mt-1 text-slate-600">Pick an auction to see and edit its players.</p>
      </header>
      <section className={card}>
        {auctions.isPending && <p className="text-slate-600">Loading auctions…</p>}
        {auctions.isError && <ErrorNote>{errorText(auctions.error)}</ErrorNote>}
        {auctions.data?.length === 0 && (
          <p className="text-slate-600">
            No auctions yet. <Link to="/admin/auctions" className="font-semibold text-indigo-700 hover:underline">Create one</Link> first.
          </p>
        )}
        <ul className="divide-y divide-slate-100">
          {auctions.data?.map((a) => (
            <li key={a.id}>
              <Link to={`/admin/players/${a.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                <span className="font-semibold text-slate-900">{a.name}</span>
                <span className="flex items-center gap-3 text-sm text-indigo-700">
                  <StatusBadge status={a.status} />
                  Players →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** /admin/players/:auctionId: every player, with add, edit and delete. */
export function PlayersPage() {
  const auctionId = Number(useParams().auctionId)
  const navigate = useNavigate()
  const auctions = useQuery({ queryKey: ['auctions'], queryFn: listAuctions })
  const list = useQuery({ queryKey: ['player-list', auctionId], queryFn: () => playerList(auctionId) })
  const [editing, setEditing] = useState<number | null>(null)
  const auction = auctions.data?.find((a) => a.id === auctionId)

  if (list.isPending) return <p className="text-slate-600">Loading players…</p>
  if (list.isError) return <ErrorNote>{errorText(list.error)}</ErrorNote>

  const status = list.data.auction.status
  const draft = status === 'draft'
  const ended = status === 'completed'
  const editable = (p: PlayerEntry) => !ended && (draft || p.status === 'available')

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/admin/auctions" className="text-sm font-medium text-indigo-700 hover:underline">
            ← All auctions
          </Link>
          <h2 className="mt-1 flex items-center gap-3 font-display text-2xl font-extrabold">
            Players
            <StatusBadge status={status} />
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {list.data.players.length} players in {list.data.auction.name}. Auctioneers and bidders see this list too.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {auctions.data && auctions.data.length > 1 && (
            <select aria-label="Auction" className={`${selectClass} w-auto`} value={auctionId} onChange={(e) => navigate(`/admin/players/${e.target.value}`)}>
              {auctions.data.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <Link to="/admin/import" className={`${secondaryButton} px-3 py-1.5 text-sm`}>
            Import players
          </Link>
        </div>
      </header>

      {!draft && !ended && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          This auction has started. You can still edit players who haven't been up yet.
        </p>
      )}
      {ended && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">This auction has ended, so players are read-only.</p>
      )}

      {!ended && <AddPlayerForm auctionId={auctionId} tiers={tierNames(auction)} />}

      <section className={card} aria-label="Player list">
        <PlayerTable
          players={list.data.players}
          skin="panel"
          actions={(p) =>
            editable(p) ? (
              <>
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                  aria-expanded={editing === p.id}
                  aria-label={`Edit ${p.name}`}
                  onClick={() => setEditing(editing === p.id ? null : p.id)}
                >
                  {editing === p.id ? 'Close' : 'Edit'}
                </button>
                <DeleteButton auctionId={auctionId} player={p} />
              </>
            ) : null
          }
          extra={(p) =>
            editing === p.id ? (
              <EditPlayerForm auctionId={auctionId} player={p} tiers={tierNames(auction)} onDone={() => setEditing(null)} />
            ) : null
          }
        />
      </section>
    </div>
  )
}

function tierNames(auction: Auction | undefined): string[] {
  return auction ? Object.keys(auction.tier_limits) : []
}

function useRefreshPlayers(auctionId: number) {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['player-list', auctionId] })
    void queryClient.invalidateQueries({ queryKey: ['setup', auctionId] })
  }
}

interface Draft {
  name: string
  category: string
  tier: string
  base: string
  captain: boolean
}

function draftProblem(d: Draft): string | null {
  if (!d.name.trim()) return 'Add a name.'
  if (!/^\d+$/.test(d.base.trim())) return 'Base points must be a whole number, 0 or more.'
  return null
}

function PlayerFields({ d, set, tiers, idPrefix }: { d: Draft; set: (patch: Partial<Draft>) => void; tiers: string[]; idPrefix: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1.4fr_1fr_1fr_auto] lg:items-end">
      <label className="block">
        <span className={labelClass}>Name</span>
        <input id={`${idPrefix}-name`} className={`${inputClass} mt-1`} maxLength={120} value={d.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <label className="block">
        <span className={labelClass}>Category</span>
        <input className={`${inputClass} mt-1`} maxLength={60} value={d.category} placeholder="Forward" onChange={(e) => set({ category: e.target.value })} />
      </label>
      <label className="block">
        <span className={labelClass}>Tier</span>
        {tiers.length > 0 ? (
          <select className={`${selectClass} mt-1`} value={d.tier} onChange={(e) => set({ tier: e.target.value })}>
            <option value="">No tier</option>
            {tiers.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            {d.tier && !tiers.includes(d.tier) && <option value={d.tier}>{d.tier}</option>}
          </select>
        ) : (
          <input className={`${inputClass} mt-1`} maxLength={30} value={d.tier} onChange={(e) => set({ tier: e.target.value })} />
        )}
      </label>
      <label className="block">
        <span className={labelClass}>Base points</span>
        <input className={`${inputClass} mt-1`} inputMode="numeric" value={d.base} onChange={(e) => set({ base: e.target.value.replace(/\D/g, '') })} />
      </label>
      <label className="flex items-center gap-2 pb-2 text-sm font-medium text-slate-700">
        <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={d.captain} onChange={(e) => set({ captain: e.target.checked })} />
        Captain
      </label>
    </div>
  )
}

function AddPlayerForm({ auctionId, tiers }: { auctionId: number; tiers: string[] }) {
  const empty: Draft = { name: '', category: '', tier: '', base: '', captain: false }
  const [d, setD] = useState<Draft>(empty)
  const [problem, setProblem] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const refresh = useRefreshPlayers(auctionId)
  const add = useMutation({
    mutationFn: async () => {
      const created = (await addPlayer(auctionId, {
        name: d.name.trim(),
        category: d.category.trim(),
        tier: d.tier,
        base_points: Number(d.base),
        is_captain: d.captain,
      })) as { id: number }
      if (!photo) return null
      try {
        await setPlayerPhoto(auctionId, created.id, photo)
        return null
      } catch (err) {
        return errorText(err)
      }
    },
    onSuccess: (photoError) => {
      setAdded(photoError ? `${d.name.trim()} added, but the photo didn't upload: ${photoError}` : `${d.name.trim()} added.`)
      setD(empty)
      setPhoto(null)
      if (photoInput.current) photoInput.current.value = ''
      refresh()
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setAdded(null)
    const p = draftProblem(d) ?? (photo ? pictureProblem(photo) : null)
    setProblem(p)
    if (!p) add.mutate()
  }

  return (
    <form onSubmit={onSubmit} className={`${card} space-y-3`} aria-label="Add a player">
      <h3 className="font-display text-lg font-bold">Add a player</h3>
      <PlayerFields d={d} set={(patch) => setD({ ...d, ...patch })} tiers={tiers} idPrefix="new-player" />
      <label className="block">
        <span className={labelClass}>Photo (optional, any picture)</span>
        <input
          ref={photoInput}
          type="file"
          accept={IMAGE_ACCEPT}
          className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
      </label>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {add.isError && <ErrorNote>{errorText(add.error)}</ErrorNote>}
      {added && (
        <p role="status" className="text-sm font-medium text-emerald-700">
          {added}
        </p>
      )}
      <button type="submit" className={primaryButton} disabled={add.isPending}>
        {add.isPending ? 'Adding…' : 'Add player'}
      </button>
    </form>
  )
}

function EditPlayerForm({ auctionId, player, tiers, onDone }: { auctionId: number; player: PlayerEntry; tiers: string[]; onDone: () => void }) {
  const [d, setD] = useState<Draft>({
    name: player.name,
    category: player.category,
    tier: player.tier,
    base: String(player.base_points),
    captain: player.is_captain,
  })
  const [problem, setProblem] = useState<string | null>(null)
  const refresh = useRefreshPlayers(auctionId)

  const changes: PlayerInput = {}
  if (d.name.trim() !== player.name) changes.name = d.name.trim()
  if (d.category.trim() !== player.category) changes.category = d.category.trim()
  if (d.tier !== player.tier) changes.tier = d.tier
  if (d.base.trim() !== String(player.base_points)) changes.base_points = Number(d.base)
  if (d.captain !== player.is_captain) changes.is_captain = d.captain

  const save = useMutation({
    mutationFn: () => updatePlayer(auctionId, player.id, changes),
    onSuccess: () => {
      refresh()
      onDone()
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const p = draftProblem(d)
    setProblem(p)
    if (!p && Object.keys(changes).length > 0) save.mutate()
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3" aria-label={`Edit ${player.name}`}>
      <PictureField
        label="photo"
        url={player.photo_url}
        preview="h-20 w-20 rounded-xl object-cover object-top"
        onUpload={(file) => setPlayerPhoto(auctionId, player.id, file)}
        onRemove={() => removePlayerPhoto(auctionId, player.id)}
        onDone={refresh}
      />
      <PlayerFields d={d} set={(patch) => setD({ ...d, ...patch })} tiers={tiers} idPrefix={`p${player.id}`} />
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {save.isError && <ErrorNote>{errorText(save.error)}</ErrorNote>}
      <div className="flex gap-2">
        <button type="submit" className={`${primaryButton} px-3 py-1.5 text-sm`} disabled={save.isPending || Object.keys(changes).length === 0}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" className={`${secondaryButton} px-3 py-1.5 text-sm`} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function DeleteButton({ auctionId, player }: { auctionId: number; player: PlayerEntry }) {
  const [confirming, setConfirming] = useState(false)
  const refresh = useRefreshPlayers(auctionId)
  const remove = useMutation({ mutationFn: () => deletePlayer(auctionId, player.id), onSuccess: refresh })

  if (remove.isError) {
    return (
      <span role="alert" className="max-w-56 text-xs font-medium text-red-700">
        {errorText(remove.error)}
      </span>
    )
  }
  if (!confirming) {
    return (
      <button type="button" className="rounded-md px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-50" aria-label={`Delete ${player.name}`} onClick={() => setConfirming(true)}>
        Delete
      </button>
    )
  }
  return (
    <span className="flex items-center gap-1">
      <button type="button" className="rounded-md bg-red-700 px-2 py-1 text-sm font-semibold text-white hover:bg-red-600" disabled={remove.isPending} onClick={() => remove.mutate()}>
        Yes, delete
      </button>
      <button type="button" className="rounded-md px-2 py-1 text-sm text-slate-600 hover:underline" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </span>
  )
}
