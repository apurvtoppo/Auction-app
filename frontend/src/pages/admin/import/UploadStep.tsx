import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type DragEvent, type FormEvent } from 'react'

import { ApiError } from '../../../api/client'
import {
  checkFileLocally,
  createAuction,
  downloadTemplate,
  listAuctions,
  uploadFile,
  type Auction,
  type ImportPreview,
} from '../../../api/imports'
import { ErrorNote } from '../ErrorNote'
import { card, primaryButton, secondaryButton, selectClass } from '../ui'

function formatSize(bytes: number): string {
  if (bytes < 1024) return 'Less than 1 KB'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')

/** Step 1: choose the auction, get the template, and upload a file. */
export function UploadStep({
  auctionId,
  onAuctionChange,
  onUploaded,
}: {
  auctionId: number | null
  onAuctionChange: (auction: Auction | null) => void
  onUploaded: (preview: ImportPreview) => void
}) {
  const auctions = useQuery({ queryKey: ['auctions'], queryFn: listAuctions })
  const selected = auctions.data?.find((a) => a.id === auctionId) ?? null

  return (
    <div className="space-y-5">
      <AuctionPicker
        auctions={auctions.data ?? []}
        loading={auctions.isPending}
        loadError={auctions.isError ? errorText(auctions.error) : null}
        selected={selected}
        onSelect={onAuctionChange}
      />
      <FileDrop auction={selected} onUploaded={onUploaded} />
      <TemplateCard />
    </div>
  )
}

function AuctionPicker({
  auctions,
  loading,
  loadError,
  selected,
  onSelect,
}: {
  auctions: Auction[]
  loading: boolean
  loadError: string | null
  selected: Auction | null
  onSelect: (auction: Auction | null) => void
}) {
  const queryClient = useQueryClient()
  const selectId = useId()
  const nameId = useId()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const create = useMutation({
    mutationFn: (value: string) => createAuction(value),
    onSuccess: (auction) => {
      queryClient.setQueryData<Auction[]>(['auctions'], (old) => [...(old ?? []), auction])
      onSelect(auction)
      setCreating(false)
      setName('')
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (name.trim()) create.mutate(name.trim())
  }

  return (
    <section className={card} aria-labelledby={`${selectId}-h`}>
      <h3 id={`${selectId}-h`} className="font-display text-lg font-extrabold">
        Which auction are these players for?
      </h3>
      {loadError && <div className="mt-3"><ErrorNote>{loadError}</ErrorNote></div>}
      {!creating ? (
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor={selectId} className="mb-1 block text-sm font-semibold text-slate-700">
              Auction
            </label>
            <select
              id={selectId}
              className={selectClass}
              disabled={loading}
              value={selected?.id ?? ''}
              onChange={(e) => onSelect(auctions.find((a) => a.id === Number(e.target.value)) ?? null)}
            >
              <option value="">{loading ? 'Loading auctions…' : auctions.length ? 'Choose an auction' : 'No auctions yet'}</option>
              {auctions.map((a) => (
                <option key={a.id} value={a.id} disabled={a.status === 'completed'}>
                  {a.name} ({a.status})
                </option>
              ))}
            </select>
          </div>
          <button type="button" className={secondaryButton} onClick={() => setCreating(true)}>
            + New auction
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor={nameId} className="mb-1 block text-sm font-semibold text-slate-700">
              New auction name
            </label>
            <input
              id={nameId}
              autoFocus
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={selectClass}
              placeholder="e.g. Office Premier League"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className={primaryButton} disabled={!name.trim() || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create'}
            </button>
            <button type="button" className={secondaryButton} onClick={() => setCreating(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {create.isError && <div className="mt-3"><ErrorNote>{errorText(create.error)}</ErrorNote></div>}
      {selected && Object.keys(selected.tier_limits).length > 0 && (
        <p className="mt-3 text-sm text-slate-600">
          Tiers in this auction: <strong>{Object.keys(selected.tier_limits).join(', ')}</strong>. Other tiers will be flagged.
        </p>
      )}
    </section>
  )
}

function FileDrop({ auction, onUploaded }: { auction: Auction | null; onUploaded: (p: ImportPreview) => void }) {
  const inputId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const upload = useMutation({
    mutationFn: ({ id, f }: { id: number; f: File }) => uploadFile(id, f),
    onSuccess: onUploaded,
  })

  function choose(f: File | undefined) {
    upload.reset()
    if (!f) return
    const problem = checkFileLocally(f)
    setLocalError(problem)
    setFile(problem ? null : f)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    choose(e.dataTransfer.files[0])
  }

  const disabled = !auction
  return (
    <section className={card} aria-labelledby={`${inputId}-h`}>
      <h3 id={`${inputId}-h`} className="font-display text-lg font-extrabold">
        Upload your player list
      </h3>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={disabled ? (e) => e.preventDefault() : onDrop}
        className={`mt-3 rounded-xl border-2 border-dashed p-6 text-center transition ${
          disabled
            ? 'border-slate-200 bg-slate-50 text-slate-400'
            : dragging
              ? 'border-indigo-500 bg-indigo-50'
              : 'border-slate-300 bg-slate-50 hover:border-indigo-400'
        }`}
      >
        <div className="text-4xl" aria-hidden>
          📄
        </div>
        <p className="mt-2 font-semibold text-slate-800">
          {file ? file.name : 'Drag an Excel (.xlsx) or CSV file here'}
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {file ? formatSize(file.size) : 'Up to 5 MB. Only the first sheet is read.'}
        </p>
        <label
          htmlFor={inputId}
          className={`${secondaryButton} mt-4 ${disabled ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}
        >
          {file ? 'Choose a different file' : 'Choose file'}
        </label>
        <input
          id={inputId}
          type="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          disabled={disabled}
          aria-label="Player file"
          onChange={(e) => {
            choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {disabled && <p className="mt-3 text-sm text-slate-500">Choose an auction first.</p>}
      </div>
      {(localError || upload.isError) && (
        <div className="mt-3">
          <ErrorNote>{localError ?? errorText(upload.error)}</ErrorNote>
        </div>
      )}
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          className={primaryButton}
          disabled={!auction || !file || upload.isPending}
          aria-busy={upload.isPending}
          onClick={() => auction && file && upload.mutate({ id: auction.id, f: file })}
        >
          {upload.isPending ? 'Reading file…' : 'Upload and preview'}
        </button>
      </div>
    </section>
  )
}

function TemplateCard() {
  const download = useMutation({
    mutationFn: downloadTemplate,
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'players_template.xlsx'
      a.click()
      URL.revokeObjectURL(url)
    },
  })
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 p-5 sm:flex-row sm:items-center">
      <div className="flex-1">
        <h3 className="font-semibold text-slate-900">Not sure how to lay out the file?</h3>
        <p className="text-sm text-slate-600">
          The template has columns for name, category, tier, base points and captain, with sample players.
        </p>
        {download.isError && <div className="mt-2"><ErrorNote>{errorText(download.error)}</ErrorNote></div>}
      </div>
      <button type="button" className={secondaryButton} onClick={() => download.mutate()} disabled={download.isPending}>
        {download.isPending ? 'Downloading…' : '⬇ Download template'}
      </button>
    </section>
  )
}
