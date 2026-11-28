import { RoleShell } from '../../components/RoleShell'

/** Placeholder read-only display. */
export function SpectatorDisplay() {
  return (
    <RoleShell title="Live auction" className="bg-indigo-950 text-indigo-50" barClassName="bg-indigo-900/80">
      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-2xl bg-indigo-900/60 p-8">
          <h2 className="font-display text-4xl font-extrabold">The auction hasn't started</h2>
          <p className="mt-3 text-indigo-200">The current player, bid ticker and teams will show here.</p>
        </section>
        <aside className="rounded-2xl bg-indigo-900/60 p-6">
          <h2 className="font-display text-xl font-extrabold">Chat</h2>
          <p className="mt-2 text-sm text-indigo-200">Coming soon.</p>
        </aside>
      </div>
    </RoleShell>
  )
}
