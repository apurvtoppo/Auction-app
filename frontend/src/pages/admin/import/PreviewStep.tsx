import type { ImportPreview } from '../../../api/imports'
import { card, primaryButton, secondaryButton } from '../ui'

/** Step 2: show the first rows exactly as read, so the admin can check the right file was used. */
export function PreviewStep({
  preview,
  onBack,
  onNext,
}: {
  preview: ImportPreview
  onBack: () => void
  onNext: () => void
}) {
  return (
    <section className={card} aria-labelledby="preview-h">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="preview-h" className="font-display text-lg font-extrabold">
          Does this look right?
        </h3>
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">{preview.filename}</strong> · {preview.columns.length} columns ·{' '}
          showing {preview.preview.length} of {preview.total_rows} rows
        </p>
      </div>
      <DataTable columns={preview.columns} rows={preview.preview} />
      <div className="mt-5 flex justify-between gap-3">
        <button type="button" className={secondaryButton} onClick={onBack}>
          Upload a different file
        </button>
        <button type="button" className={primaryButton} onClick={onNext}>
          Next: map columns
        </button>
      </div>
    </section>
  )
}

/** Plain table of uploaded cells. Values are rendered as text only (React escapes them). */
export function DataTable({ columns, rows }: { columns: string[]; rows: Record<string, string>[] }) {
  return (
    <div className="mt-4 max-h-[28rem] overflow-auto rounded-lg border border-slate-200">
      <table className="min-w-full text-left text-sm">
        <thead className="sticky top-0 bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">#</th>
            {columns.map((c) => (
              <th key={c} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, i) => (
            <tr key={i} className="odd:bg-white even:bg-slate-50/60">
              <td className="px-3 py-2 text-slate-400">{i + 1}</td>
              {columns.map((c) => (
                <td key={c} className="max-w-[16rem] truncate whitespace-nowrap px-3 py-2 text-slate-800" title={row[c]}>
                  {row[c] || <span className="text-slate-300">–</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
