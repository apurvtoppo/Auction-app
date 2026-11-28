import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import type { Role } from '../api/types'
import { useAuth } from '../hooks/useAuth'
import { homePathFor } from '../roles'
import { FullPageMessage } from './FullPageMessage'

/**
 * Route guard. This is only a UI convenience: the server checks roles on every request.
 * Without `role` it only requires a logged-in user.
 */
export function RequireRole({ role, children }: { role?: Role; children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageMessage>Loading…</FullPageMessage>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (role && !user.roles.includes(role)) return <Navigate to={homePathFor(user.roles)} replace />
  return <>{children}</>
}
