import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../hooks/useAuth'

/** Thin top bar shared by every role view: who is logged in, switch view, log out. */
export function RoleShell({
  title,
  className,
  barClassName,
  children,
}: {
  title: string
  className: string
  barClassName: string
  children: ReactNode
}) {
  const { user, signOut } = useAuth()
  const multiRole = (user?.roles.length ?? 0) > 1

  return (
    <div className={`min-h-screen ${className}`}>
      <header className={`flex items-center justify-between gap-3 px-4 py-3 sm:px-6 ${barClassName}`}>
        <h1 className="font-display text-lg font-extrabold tracking-tight">{title}</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden opacity-80 sm:inline">{user?.display_name}</span>
          {multiRole && (
            <Link to="/choose" className="rounded-md px-2 py-1 underline-offset-4 hover:underline">
              Switch view
            </Link>
          )}
          <button
            type="button"
            onClick={signOut}
            className="rounded-md border border-current/30 px-3 py-1 font-medium hover:bg-current/10"
          >
            Log out
          </button>
        </div>
      </header>
      <main className="px-4 py-6 sm:px-6">{children}</main>
    </div>
  )
}
