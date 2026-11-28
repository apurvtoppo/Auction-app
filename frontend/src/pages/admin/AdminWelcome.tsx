import { Link } from 'react-router-dom'

export function AdminWelcome() {
  return (
    <section className="rounded-xl bg-white p-6 shadow-sm">
      <h2 className="font-display text-2xl font-extrabold">Welcome</h2>
      <p className="mt-2 text-slate-600">
        Set up an auction in three steps: add your users, import players, then set the rules and teams.
      </p>
      <ol className="mt-5 flex flex-wrap gap-3">
        {[
          { to: '/admin/users', label: '1. Users and roles' },
          { to: '/admin/import', label: '2. Import players' },
          { to: '/admin/auctions', label: '3. Rules and teams' },
        ].map((s) => (
          <li key={s.to}>
            <Link
              to={s.to}
              className="inline-block rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white hover:bg-indigo-500"
            >
              {s.label}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
