import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { errorText } from '../../../api/errors'
import { createAuction, deleteAuction, listAuctions, type Auction } from '../../../api/imports'
import { ErrorNote } from '../ErrorNote'
import { StatusBadge } from '../StatusBadge'
import { card, dangerButton, inputClass, labelClass, primaryButton, secondaryButton } from '../ui'

/** Admin: every auction, and a quick form to start a new one. */
export function AuctionsPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const auctions = useQuery({ queryKey: ['auctions'], queryFn: listAuctions })
  const [name, setName] = useState('')

  const create = useMutation({
    mutationFn: () => createAuction(name.trim()),
    onSuccess: (a) => {
      void queryClient.invalidateQueries({ queryKey: ['auctions'] })
      navigate(`/admin/auctions/${a.id}`)
    },
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (name.trim()) create.mutate()
  }

  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold">Auctions</h2>
        <p className="mt-1 text-slate-600">Edit an auction to change its name, rules, teams, points and captains.</p>
      </header>

      <form onSubmit={onSubmit} className={`${card} flex flex-col gap-3 sm:flex-row sm:items-end`}>
        <div className="flex-1">
          <label htmlFor="new-auction" className={labelClass}>
            New auction name
          </label>
          <input
            id="new-auction"
            className={`${inputClass} mt-1`}
            value={name}
            maxLength={120}
            placeholder="Office Premier League"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button type="submit" className={primaryButton} disabled={!name.trim() || create.isPending}>
          {create.isPending ? 'Creating…' : 'Create auction'}
        </button>
      </form>
      {create.isError && <ErrorNote>{errorText(create.error)}</ErrorNote>}

      <section className={card} aria-label="All auctions">
        {auctions.isPending && <p className="text-slate-600">Loading auctions…</p>}
        {auctions.isError && <ErrorNote>{errorText(auctions.error)}</ErrorNote>}
        {auctions.data?.length === 0 && <p className="text-slate-600">No auctions yet. Create the first one above.</p>}
        {auctions.data && auctions.data.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {auctions.data.map((a) => (
              <AuctionRow key={a.id} auction={a} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

const RUNNING = new Set(['live', 'paused'])

/** One auction: name and status, Edit, Players, and Delete with an inline confirm. */
function AuctionRow({ auction }: { auction: Auction }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const running = RUNNING.has(auction.status)
  const remove = useMutation({
    mutationFn: () => deleteAuction(auction.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auctions'] })
      void queryClient.invalidateQueries({ queryKey: ['lobby'] })
    },
  })

  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-2">
        <Link to={`/admin/auctions/${auction.id}`} className="flex min-w-0 items-center gap-3 hover:underline">
          <span className="truncate font-semibold text-slate-900">{auction.name}</span>
          <StatusBadge status={auction.status} />
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/admin/auctions/${auction.id}`} className={`${secondaryButton} px-3 py-1.5 text-sm`} aria-label={`Edit ${auction.name}`}>
            Edit
          </Link>
          <Link to={`/admin/players/${auction.id}`} className={`${secondaryButton} px-3 py-1.5 text-sm`} aria-label={`Players in ${auction.name}`}>
            Players
          </Link>
          <button
            type="button"
            className={dangerButton}
            disabled={running || remove.isPending}
            title={running ? 'End the auction before deleting it.' : undefined}
            aria-label={`Delete ${auction.name}`}
            onClick={() => setConfirming(true)}
          >
            Delete
          </button>
        </div>
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Delete ${auction.name}?`} className="mx-2 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          <span className="flex-1">
            Delete <strong>{auction.name}</strong> with all its players, teams, bids and chat? This can't be undone.
          </span>
          <button type="button" className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-600" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Deleting…' : 'Yes, delete'}
          </button>
          <button type="button" className="font-medium text-red-900 hover:underline" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {running && <p className="px-2 text-xs text-slate-500">Running auctions can't be deleted. End it first.</p>}
      {remove.isError && <ErrorNote>{errorText(remove.error)}</ErrorNote>}
    </li>
  )
}
