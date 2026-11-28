import { useState } from 'react'

import type { RowIssue, ValidationReport } from '../../../api/imports'
import { ErrorNote } from '../ErrorNote'
import { card, primaryButton, secondaryButton } from '../ui'

type Filter = 'all' | RowIssue['status']

const STATUS_STYLE: Record<RowIssue['status'], { label: string; badge: string }> = {
  error: { label: 'Error', badge: 'bg-red-100 text-red-800' },
  duplicate: { label: 'Duplicate', badge: 'bg-amber-100 text-amber-900' },
  warning: { label: 'Warning', badge: 'bg-sky-100 text-sky-900' },
}

/** Step 4: the validation report, with row-level problems and the confirm button. */
export function ReviewStep({
  report,
  keepRows,
  confirming,
  error,
  onToggleKeep,
  onBack,
  onConfirm,
}: {
  report: ValidationReport
  keepRows: ReadonlySet<number>
  confirming: boolean
  error: string | null
  onToggleKeep: (row: number, keep: boolean) => void
  onBack: () => void
  onConfirm: () => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const toImport = report.valid_rows + keepRows.size
  const shown = filter === 'all' ? report.issues : report.issues.filter((i) => i.status === filter)
  const filters: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: report.issues.length },
    { key: 'error', label: 'Errors', count: report.error_rows },
    { key: 'duplicate', label: 'Duplicates', count: report.duplicate_rows },
    { key: 'warning', label: 'Warnings', count: report.warning_rows },
  ]

  return (
    <section className={card} aria-labelledby="review-h">
      <h3 id="review-h" className="font-display text-lg font-extrabold">
        Check before importing
      </h3>
      <p className="mt-1 text-sm text-slate-600">
        {report.mode === 'replace'
          ? 'Existing players in this auction will be replaced.'
          : 'These players will be added to the auction.'}{' '}
        Rows with errors are skipped.
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Ready to import" value={toImport} tone="text-emerald-700" />
        <Stat label="Errors (skipped)" value={report.error_rows} tone="text-red-700" />
        <Stat label="Duplicates" value={report.duplicate_rows} tone="text-amber-800" />
        <Stat label="Captains" value={report.captains} tone="text-slate-900" />
      </dl>
      {report.tiers_found.length > 0 && (
        <p className="mt-3 text-sm text-slate-600">
          Tiers found: <strong className="text-slate-900">{report.tiers_found.join(', ')}</strong>
        </p>
      )}

      {report.issues.length === 0 ? (
        <p className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 font-medium text-emerald-800">
          🎉 Every row looks good.
        </p>
      ) : (
        <div className="mt-5">
          <div role="group" aria-label="Filter rows" className="flex flex-wrap gap-2">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-full border px-3 py-1 text-sm font-medium ${
                  filter === f.key ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {f.label} ({f.count})
              </button>
            ))}
          </div>
          <ul className="mt-3 space-y-2 sm:hidden" aria-label="Rows that need attention">
            {shown.map((issue) => (
              <IssueCard key={issue.row} issue={issue} kept={keepRows.has(issue.row)} onToggleKeep={onToggleKeep} />
            ))}
          </ul>
          <div className="mt-3 hidden max-h-[26rem] overflow-auto rounded-lg border border-slate-200 sm:block">
            <table className="min-w-full text-left text-sm">
              <caption className="sr-only">Rows that need attention</caption>
              <thead className="sticky top-0 bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">Row</th>
                  <th scope="col" className="px-3 py-2">Name</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">What to fix</th>
                  <th scope="col" className="px-3 py-2">Keep?</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((issue) => (
                  <IssueRow key={issue.row} issue={issue} kept={keepRows.has(issue.row)} onToggleKeep={onToggleKeep} />
                ))}
              </tbody>
            </table>
          </div>
          {report.duplicate_rows > 0 && (
            <p className="mt-2 text-xs text-slate-500">Duplicates are skipped unless you tick Keep.</p>
          )}
        </div>
      )}

      {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
      <div className="mt-5 flex flex-col-reverse justify-between gap-3 sm:flex-row">
        <button type="button" className={secondaryButton} onClick={onBack}>
          Back to columns
        </button>
        <button
          type="button"
          className={primaryButton}
          disabled={toImport === 0 || confirming}
          aria-busy={confirming}
          onClick={onConfirm}
        >
          {confirming ? 'Importing…' : `Import ${toImport} ${toImport === 1 ? 'player' : 'players'}`}
        </button>
      </div>
    </section>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className={`font-display text-3xl font-extrabold ${tone}`}>{value}</dd>
    </div>
  )
}

function IssueCard({
  issue,
  kept,
  onToggleKeep,
}: {
  issue: RowIssue
  kept: boolean
  onToggleKeep: (row: number, keep: boolean) => void
}) {
  const style = STATUS_STYLE[issue.status]
  return (
    <li className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 break-words font-medium text-slate-900">
          <span className="mr-2 font-mono text-sm text-slate-500">Row {issue.row}</span>
          {issue.name || <span className="italic text-slate-400">(blank)</span>}
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${style.badge}`}>{style.label}</span>
      </div>
      <ul className="mt-1 text-sm text-slate-700">
        {issue.messages.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      {issue.status === 'duplicate' && (
        <label className="mt-2 flex items-center gap-2 text-sm font-medium text-slate-800">
          <input
            type="checkbox"
            checked={kept}
            onChange={(e) => onToggleKeep(issue.row, e.target.checked)}
            className="h-5 w-5 accent-indigo-600"
          />
          Keep this row anyway
        </label>
      )}
    </li>
  )
}

function IssueRow({
  issue,
  kept,
  onToggleKeep,
}: {
  issue: RowIssue
  kept: boolean
  onToggleKeep: (row: number, keep: boolean) => void
}) {
  const style = STATUS_STYLE[issue.status]
  return (
    <tr className="align-top">
      <td className="px-3 py-2 font-mono text-slate-600">{issue.row}</td>
      <td className="max-w-[12rem] break-words px-3 py-2 font-medium text-slate-900">
        {issue.name || <span className="italic text-slate-400">(blank)</span>}
      </td>
      <td className="px-3 py-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${style.badge}`}>{style.label}</span>
      </td>
      <td className="px-3 py-2 text-slate-700">
        <ul className="space-y-0.5">
          {issue.messages.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </td>
      <td className="px-3 py-2">
        {issue.status === 'duplicate' && (
          <input
            type="checkbox"
            checked={kept}
            onChange={(e) => onToggleKeep(issue.row, e.target.checked)}
            aria-label={`Keep row ${issue.row} anyway`}
            className="h-4 w-4 accent-indigo-600"
          />
        )}
      </td>
    </tr>
  )
}
