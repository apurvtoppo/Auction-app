import { RoleShell } from '../../components/RoleShell'

const SECTIONS = ['Auctions', 'Import players', 'Players', 'Teams', 'Users and roles', 'Live monitor', 'Results']

/** Placeholder control panel. Real sections arrive in later slices. */
export function AdminHome() {
  return (
    <RoleShell title="Admin control panel" className="bg-slate-100 text-slate-900" barClassName="bg-white border-b border-slate-200">
      <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-[14rem_1fr]">
        <nav aria-label="Admin sections" className="rounded-xl bg-white p-3 shadow-sm">
          <ul className="space-y-1 text-sm">
            {SECTIONS.map((s) => (
              <li key={s} className="rounded-md px-3 py-2 text-slate-500">
                {s}
              </li>
            ))}
          </ul>
        </nav>
        <section className="rounded-xl bg-white p-6 shadow-sm">
          <h2 className="font-display text-2xl font-extrabold">Welcome</h2>
          <p className="mt-2 text-slate-600">Auction setup, imports and user management are coming next.</p>
        </section>
      </div>
    </RoleShell>
  )
}
