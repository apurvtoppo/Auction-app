import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { errorText } from '../../../api/errors'
import { createAuction, listAuctions } from '../../../api/imports'
import { ErrorNote } from '../ErrorNote'
import { StatusBadge } from '../StatusBadge'
import { card, inputClass, labelClass, primaryButton } from '../ui'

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
        <p className="mt-1 text-slate-600">Open an auction to set its rules, teams, points and captains.</p>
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
              <li key={a.id}>
                <Link
                  to={`/admin/auctions/${a.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-slate-50"
                >
                  <span className="font-semibold text-slate-900">{a.name}</span>
                  <span className="flex items-center gap-3 text-sm text-indigo-700">
                    <StatusBadge status={a.status} />
                    Set up →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
