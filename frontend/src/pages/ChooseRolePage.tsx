import { Link } from 'react-router-dom'

import { useAuth } from '../hooks/useAuth'
import { ROLE_INFO } from '../roles'

/** Shown to users with more than one role (SPEC.md section 2). */
export function ChooseRolePage() {
  const { user, signOut } = useAuth()
  if (!user) return null

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-12 text-white">
      <div className="mx-auto max-w-2xl">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">
          Hi {user.display_name}, which view?
        </h1>
        <p className="mt-2 text-slate-400">You have more than one role. You can switch any time.</p>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {user.roles.map((role) => {
            const info = ROLE_INFO[role]
            return (
              <li key={role}>
                <Link
                  to={info.path}
                  className="block rounded-2xl bg-white p-5 text-slate-900 transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-amber-500/20 focus-visible:outline-4 focus-visible:outline-amber-400"
                >
                  <span className="text-3xl" aria-hidden>
                    {info.emoji}
                  </span>
                  <span className="mt-2 block font-display text-xl font-extrabold">{info.label}</span>
                  <span className="mt-1 block text-sm text-slate-600">{info.blurb}</span>
                </Link>
              </li>
            )
          })}
        </ul>
        <button type="button" onClick={signOut} className="mt-8 text-sm text-slate-400 underline">
          Log out
        </button>
      </div>
    </div>
  )
}
