import type { SetupCheck } from '../../../api/setup'

/** What still needs fixing before the auction can start. Errors block; warnings are advice. */
export function ReadinessCard({ checks, ready, draft }: { checks: SetupCheck[]; ready: boolean; draft: boolean }) {
  if (!draft) return null
  const tone = ready
    ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
    : 'border-amber-200 bg-amber-50 text-amber-950'
  return (
    <section aria-label="Readiness" className={`rounded-xl border px-4 py-3 ${tone}`}>
      <h3 className="font-semibold">{ready ? '✓ Ready to start' : 'Before you start'}</h3>
      {checks.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {checks.map((c) => (
            <li key={c.message} className="flex gap-2">
              <span aria-hidden="true">{c.level === 'error' ? '✗' : '!'}</span>
              <span>
                <span className="sr-only">{c.level === 'error' ? 'Must fix: ' : 'Check: '}</span>
                {c.message}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
