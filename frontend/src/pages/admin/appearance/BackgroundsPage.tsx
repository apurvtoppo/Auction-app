import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'

import {
  chooseBackground,
  deleteBackground,
  IMAGE_TYPES,
  listBackgrounds,
  NO_BACKGROUND,
  uploadBackground,
  type Background,
} from '../../../api/appearance'
import { errorText } from '../../../api/errors'
import { APPEARANCE_KEY } from '../../../hooks/useBackground'
import { ErrorNote } from '../ErrorNote'
import { card, inputClass, labelClass, primaryButton } from '../ui'

const CHOICES_KEY = ['backgrounds'] as const

/** Admin: pick the football background everyone sees, or upload your own picture. */
export function BackgroundsPage() {
  const queryClient = useQueryClient()
  const list = useQuery({ queryKey: CHOICES_KEY, queryFn: listBackgrounds })
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: CHOICES_KEY })
    void queryClient.invalidateQueries({ queryKey: APPEARANCE_KEY })
  }
  const choose = useMutation({ mutationFn: chooseBackground, onSuccess: refresh })
  const remove = useMutation({ mutationFn: deleteBackground, onSuccess: refresh })

  return (
    <div className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-extrabold">Background picture</h2>
        <p className="mt-1 text-slate-600">
          Shown faintly behind every screen, including the login page. It sits under the auction theme's colours, so text
          stays readable.
        </p>
      </header>

      <UploadForm maxMb={list.data?.max_upload_mb ?? 3} onDone={refresh} />

      <section className={card} aria-label="Choose a background">
        {list.isPending && <p className="text-slate-600">Loading pictures…</p>}
        {list.isError && <ErrorNote>{errorText(list.error)}</ErrorNote>}
        {choose.isError && <ErrorNote>{errorText(choose.error)}</ErrorNote>}
        {remove.isError && <ErrorNote>{errorText(remove.error)}</ErrorNote>}
        {list.data && (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.choices.map((b) => (
              <Choice
                key={b.key}
                background={b}
                active={list.data.active_key === b.key}
                busy={choose.isPending || remove.isPending}
                onUse={() => choose.mutate(b.key)}
                onDelete={b.builtin ? undefined : () => remove.mutate(b.key)}
              />
            ))}
            <li className={`flex flex-col justify-between rounded-xl border-2 p-3 ${list.data.active_key === NO_BACKGROUND ? 'border-indigo-600' : 'border-slate-200'}`}>
              <div className="grid aspect-[16/10] place-items-center rounded-lg bg-slate-100 text-sm text-slate-500">Plain colours</div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">No picture</span>
                {list.data.active_key === NO_BACKGROUND ? (
                  <ActiveTag />
                ) : (
                  <button type="button" className="text-sm font-semibold text-indigo-700 hover:underline" disabled={choose.isPending} onClick={() => choose.mutate(NO_BACKGROUND)}>
                    Use this
                  </button>
                )}
              </div>
            </li>
          </ul>
        )}
      </section>
    </div>
  )
}

function ActiveTag() {
  return <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">In use</span>
}

function Choice({
  background,
  active,
  busy,
  onUse,
  onDelete,
}: {
  background: Background
  active: boolean
  busy: boolean
  onUse: () => void
  onDelete?: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  return (
    <li className={`flex flex-col rounded-xl border-2 p-3 ${active ? 'border-indigo-600' : 'border-slate-200'}`}>
      <img src={background.url} alt="" loading="lazy" className="aspect-[16/10] w-full rounded-lg bg-slate-200 object-cover" />
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-semibold text-slate-900" title={background.label}>
          {background.label}
          {!background.builtin && <span className="ml-1.5 text-xs font-medium text-slate-500">(uploaded)</span>}
        </span>
        {active ? (
          <ActiveTag />
        ) : (
          <button type="button" className="shrink-0 text-sm font-semibold text-indigo-700 hover:underline" disabled={busy} onClick={onUse} aria-label={`Use ${background.label}`}>
            Use this
          </button>
        )}
      </div>
      {onDelete && (
        <div className="mt-2 text-sm">
          {confirming ? (
            <span className="flex items-center gap-2">
              <button type="button" className="rounded-md bg-red-700 px-2 py-1 font-semibold text-white hover:bg-red-600" disabled={busy} onClick={onDelete}>
                Yes, delete
              </button>
              <button type="button" className="text-slate-600 hover:underline" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => setConfirming(true)} aria-label={`Delete ${background.label}`}>
              Delete
            </button>
          )}
        </div>
      )}
    </li>
  )
}

function UploadForm({ maxMb, onDone }: { maxMb: number; onDone: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const upload = useMutation({
    mutationFn: () => uploadBackground(file as File, label.trim()),
    onSuccess: () => {
      setFile(null)
      setLabel('')
      if (fileInput.current) fileInput.current.value = ''
      onDone()
    },
  })

  function pick(f: File | null) {
    setFile(f)
    setProblem(
      f && !IMAGE_TYPES.includes(f.type)
        ? 'Please pick a PNG, JPEG or WebP picture.'
        : f && f.size > maxMb * 1024 * 1024
          ? `Pictures can be at most ${maxMb} MB.`
          : null,
    )
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (file && !problem) upload.mutate()
  }

  return (
    <form onSubmit={onSubmit} className={`${card} space-y-3`} aria-label="Upload your own picture">
      <h3 className="font-display text-lg font-bold">Upload your own picture</h3>
      <p className="text-sm text-slate-600">
        PNG, JPEG or WebP, up to {maxMb} MB. A wide picture (at least 1600 × 1000) looks best. It becomes the background
        straight away.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Picture</span>
          <input
            ref={fileInput}
            type="file"
            accept={IMAGE_TYPES.join(',')}
            className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Name (optional)</span>
          <input className={`${inputClass} mt-1`} maxLength={80} placeholder="Our home ground" value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
      </div>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {upload.isError && <ErrorNote>{errorText(upload.error)}</ErrorNote>}
      <button type="submit" className={primaryButton} disabled={!file || !!problem || upload.isPending}>
        {upload.isPending ? 'Uploading…' : 'Upload and use'}
      </button>
    </form>
  )
}
