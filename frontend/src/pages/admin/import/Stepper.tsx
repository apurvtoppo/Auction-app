import { STEPS, type StepIndex } from './steps'

/** Progress across the top of the wizard. Finished steps can be clicked to go back. */
export function Stepper({ current, onGoTo }: { current: StepIndex; onGoTo: (step: StepIndex) => void }) {
  const locked = current === 4 // after import, there is no going back into the old upload
  return (
    <nav aria-label="Import progress">
      <ol className="flex items-center gap-1 sm:gap-2">
        {STEPS.map((label, i) => {
          const index = i as StepIndex
          const done = index < current || (locked && index === current)
          const active = index === current
          const circle = done
            ? 'bg-indigo-600 text-white'
            : active
              ? 'bg-white text-indigo-700 ring-2 ring-indigo-600'
              : 'bg-slate-200 text-slate-500'
          const content = (
            <>
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${circle}`} aria-hidden>
                {done ? '✓' : index + 1}
              </span>
              <span className={`hidden text-sm font-semibold sm:inline ${active ? 'text-slate-900' : 'text-slate-500'}`}>
                {label}
              </span>
            </>
          )
          return (
            <li key={label} className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2" aria-current={active ? 'step' : undefined}>
              {done && !locked ? (
                <button
                  type="button"
                  onClick={() => onGoTo(index)}
                  className="flex items-center gap-2 rounded-full pr-2 hover:bg-indigo-50"
                  aria-label={`Back to ${label}`}
                >
                  {content}
                </button>
              ) : (
                <span className="flex items-center gap-2">
                  {content}
                  <span className="sr-only">{done ? '(done)' : active ? '(current step)' : ''}</span>
                </span>
              )}
              {index < STEPS.length - 1 && (
                <span aria-hidden className={`h-0.5 flex-1 rounded ${done ? 'bg-indigo-600' : 'bg-slate-200'}`} />
              )}
            </li>
          )
        })}
      </ol>
      <p className="mt-2 text-sm font-semibold text-slate-900 sm:hidden">
        Step {current + 1} of {STEPS.length}: {STEPS[current]}
      </p>
    </nav>
  )
}
