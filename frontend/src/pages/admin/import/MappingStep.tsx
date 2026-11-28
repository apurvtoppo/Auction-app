import { useId } from 'react'

import type { ImportMode, MappingField } from '../../../api/imports'
import { ErrorNote } from '../ErrorNote'
import { FIELD_INFO, FIELD_ORDER as ORDER, mappingProblem, type DraftMapping } from './mapping'
import { card, primaryButton, secondaryButton, selectClass } from '../ui'

/** Step 3: dropdowns that say which column feeds which player field. */
export function MappingStep({
  columns,
  mapping,
  mode,
  canReplace,
  checking,
  error,
  onChange,
  onModeChange,
  onBack,
  onCheck,
}: {
  columns: string[]
  mapping: DraftMapping
  mode: ImportMode
  canReplace: boolean
  checking: boolean
  error: string | null
  onChange: (m: DraftMapping) => void
  onModeChange: (mode: ImportMode) => void
  onBack: () => void
  onCheck: () => void
}) {
  const baseId = useId()
  const problem = mappingProblem(mapping)
  const mapped = new Set(ORDER.map((f) => mapping[f]).filter(Boolean))
  const extraCandidates = columns.filter((c) => !mapped.has(c))

  function setField(field: MappingField, value: string) {
    const column = value || null
    // A column that becomes a core field stops being an extra.
    onChange({ ...mapping, [field]: column, extras: mapping.extras.filter((c) => c !== column) })
  }

  function toggleExtra(column: string, on: boolean) {
    const extras = on ? [...mapping.extras, column] : mapping.extras.filter((c) => c !== column)
    onChange({ ...mapping, extras })
  }

  return (
    <section className={card} aria-labelledby={`${baseId}-h`}>
      <h3 id={`${baseId}-h`} className="font-display text-lg font-extrabold">
        Match your columns
      </h3>
      <p className="mt-1 text-sm text-slate-600">We guessed from your headers. Change anything that's wrong.</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {ORDER.map((field) => {
          const info = FIELD_INFO[field]
          const id = `${baseId}-${field}`
          const value = mapping[field] ?? ''
          const clash = !!value && ORDER.some((f) => f !== field && mapping[f] === value)
          return (
            <div key={field}>
              <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-800">
                {info.label}
                {info.required ? <span className="text-red-600"> *</span> : <span className="font-normal text-slate-500"> (optional)</span>}
              </label>
              <select
                id={id}
                value={value}
                onChange={(e) => setField(field, e.target.value)}
                aria-invalid={clash || (info.required && !value)}
                className={`${selectClass} ${clash ? 'border-red-400' : ''}`}
              >
                <option value="">{info.required ? 'Choose a column' : 'Not in my file'}</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">{info.hint}</p>
            </div>
          )
        })}
      </div>

      {extraCandidates.length > 0 && (
        <fieldset className="mt-6">
          <legend className="text-sm font-semibold text-slate-800">Other columns to keep on the player card</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {extraCandidates.map((c) => {
              const on = mapping.extras.includes(c)
              return (
                <label
                  key={c}
                  className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${
                    on ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-300 text-slate-600'
                  }`}
                >
                  <input type="checkbox" checked={on} onChange={(e) => toggleExtra(c, e.target.checked)} className="accent-indigo-600" />
                  {c}
                </label>
              )
            })}
          </div>
        </fieldset>
      )}

      <fieldset className="mt-6">
        <legend className="text-sm font-semibold text-slate-800">If the auction already has players</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <ModeOption
            checked={mode === 'append'}
            onSelect={() => onModeChange('append')}
            title="Add to them"
            text="Keep existing players. Names already there are flagged as duplicates."
          />
          <ModeOption
            checked={mode === 'replace'}
            disabled={!canReplace}
            onSelect={() => onModeChange('replace')}
            title="Replace them"
            text={canReplace ? 'Remove every existing player first.' : 'Only while the auction is a draft.'}
          />
        </div>
      </fieldset>

      <div className="mt-5 space-y-3">
        {problem && <ErrorNote>{problem}</ErrorNote>}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
      <div className="mt-5 flex justify-between gap-3">
        <button type="button" className={secondaryButton} onClick={onBack}>
          Back
        </button>
        <button type="button" className={primaryButton} disabled={!!problem || checking} aria-busy={checking} onClick={onCheck}>
          {checking ? 'Checking rows…' : 'Check rows'}
        </button>
      </div>
    </section>
  )
}

function ModeOption({
  checked,
  disabled = false,
  onSelect,
  title,
  text,
}: {
  checked: boolean
  disabled?: boolean
  onSelect: () => void
  title: string
  text: string
}) {
  return (
    <label
      className={`flex gap-3 rounded-lg border p-3 ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${
        checked ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300'
      }`}
    >
      <input type="radio" name="import-mode" checked={checked} disabled={disabled} onChange={onSelect} className="mt-1 accent-indigo-600" />
      <span>
        <span className="block font-semibold text-slate-900">{title}</span>
        <span className="block text-sm text-slate-600">{text}</span>
      </span>
    </label>
  )
}
