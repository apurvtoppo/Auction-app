import { Link } from 'react-router-dom'

export function AdminWelcome() {
  return (
    <section className="rounded-xl bg-white p-6 shadow-sm">
      <h2 className="font-display text-2xl font-extrabold">Welcome</h2>
      <p className="mt-2 text-slate-600">
        Start by importing your players from Excel or CSV. Teams, users and the live auction come next.
      </p>
      <Link
        to="/admin/import"
        className="mt-5 inline-block rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white hover:bg-indigo-500"
      >
        Import players
      </Link>
    </section>
  )
}
