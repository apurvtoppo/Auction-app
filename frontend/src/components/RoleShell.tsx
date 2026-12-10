import { APP_NAME, APP_SHORT_NAME } from '../brand'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useAuth } from '../hooks/useAuth'
import { Backdrop } from './Backdrop'
import { FlashNotice } from './FlashNotice'

/** Thin top bar shared by every role view: who is logged in, switch view, log out. */
export function RoleShell({
  title,
  className,
  barClassName,
  style,
  theme,
  actions,
  backdrop = 0.2,
  children,
}: {
  title: string
  className: string
  barClassName: string
  /** Theme colour and font variables (themes/themes.ts). */
  style?: CSSProperties
  theme?: string
  /** Extra buttons for the top bar, e.g. the player list. */
  actions?: ReactNode
  /** How strongly the admin's background picture shows through (0 to 1). */
  backdrop?: number
  children: ReactNode
}) {
  const { user, signOut } = useAuth()
  const multiRole = (user?.roles.length ?? 0) > 1

  return (
    <div className={`relative isolate min-h-screen ${className}`} style={style} data-theme={theme}>
      <Backdrop strength={backdrop} />
      <header className={`flex items-center justify-between gap-3 px-4 py-3 sm:px-6 ${barClassName}`}>
        <div className="min-w-0">
          <p className="truncate text-[0.7rem] font-semibold uppercase tracking-[0.2em] opacity-75">
            <span aria-hidden>⚽ </span>
            <span className="sm:hidden">{APP_SHORT_NAME}</span>
            <span className="hidden sm:inline">{APP_NAME}</span>
          </p>
          <h1 className="truncate font-display text-lg font-extrabold leading-tight tracking-tight">{title}</h1>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {actions}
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
      <FlashNotice />
      <main className="px-4 py-6 sm:px-6">{children}</main>
    </div>
  )
}
