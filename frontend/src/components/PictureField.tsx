import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'

import { errorText } from '../api/errors'
import { IMAGE_ACCEPT, pictureProblem } from '../api/images'

export interface PictureTone {
  /** The "Upload" button. */
  button: string
  /** "Remove" and the hint text. */
  muted: string
  error: string
}

const LIGHT: PictureTone = {
  button: 'rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100',
  muted: 'text-sm text-slate-600',
  error: 'text-sm font-medium text-red-700',
}

/**
 * Upload, change or remove one picture (a player photo or a team logo). Any picture format
 * and size works: the server converts it. Saves straight away; no separate Save button.
 */
export function PictureField({
  label,
  url,
  onUpload,
  onRemove,
  onDone,
  preview = 'h-16 w-16 rounded-xl object-cover',
  tone = LIGHT,
}: {
  /** "photo" or "logo": used in the button text. */
  label: string
  url: string | null | undefined
  onUpload: (file: File) => Promise<unknown>
  onRemove: () => Promise<unknown>
  onDone?: () => void
  preview?: string
  tone?: PictureTone
}) {
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const upload = useMutation({ mutationFn: onUpload, onSuccess: () => onDone?.() })
  const remove = useMutation({ mutationFn: onRemove, onSuccess: () => onDone?.() })
  const busy = upload.isPending || remove.isPending
  const failure = problem ?? (upload.isError ? errorText(upload.error) : remove.isError ? errorText(remove.error) : null)

  function pick(file: File | undefined) {
    if (input.current) input.current.value = ''
    if (!file) return
    const p = pictureProblem(file)
    setProblem(p)
    upload.reset()
    remove.reset()
    if (!p) upload.mutate(file)
  }

  return (
    <div className="flex items-center gap-3">
      {url ? (
        <img src={url} alt={`Current ${label}`} className={`shrink-0 bg-slate-200 ${preview}`} />
      ) : (
        <span aria-hidden className={`grid shrink-0 place-items-center border-2 border-dashed border-slate-300 text-xs text-slate-400 ${preview}`}>
          No {label}
        </span>
      )}
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className={`cursor-pointer ${tone.button} ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            {upload.isPending ? 'Uploading…' : url ? `Change ${label}` : `Add ${label}`}
          </label>
          <input
            id={inputId}
            ref={input}
            type="file"
            accept={IMAGE_ACCEPT}
            className="sr-only"
            disabled={busy}
            onChange={(e) => pick(e.target.files?.[0])}
          />
          {url && (
            <button type="button" className={`${tone.muted} font-semibold hover:underline`} disabled={busy} onClick={() => (setProblem(null), remove.mutate())}>
              {remove.isPending ? 'Removing…' : 'Remove'}
            </button>
          )}
        </div>
        {failure ? (
          <p role="alert" className={tone.error}>
            {failure}
          </p>
        ) : (
          <p className={`${tone.muted} text-xs`}>Any picture: phone photo, PNG, JPEG, HEIC, WebP, GIF…</p>
        )}
      </div>
    </div>
  )
}
