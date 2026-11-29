// Mirrors backend/app/routers/users.py. Keep the two in step.
import { apiFetch } from './client'
import type { Role, User } from './types'

export interface NewUser {
  username?: string
  email?: string
  display_name: string
  pin?: string
  roles: Role[]
}

export function listUsers(): Promise<User[]> {
  return apiFetch<User[]>('/users')
}

export function createUser(body: NewUser): Promise<User> {
  return apiFetch<User>('/users', { method: 'POST', body: JSON.stringify(body) })
}

/** `pin` is needed when a user without a PIN gets the Admin, Auctioneer or Bidder role. */
export function setRoles(userId: number, roles: Role[], pin?: string): Promise<User> {
  return apiFetch<User>(`/users/${userId}/roles`, { method: 'PUT', body: JSON.stringify({ roles, pin: pin || null }) })
}

export interface UserEdit {
  username?: string
  display_name?: string
  /** An empty string removes the email. */
  email?: string
  pin?: string
}

export function updateUser(userId: number, body: UserEdit): Promise<User> {
  return apiFetch<User>(`/users/${userId}`, { method: 'PATCH', body: JSON.stringify(body) })
}

/** Not your own profile, not the last admin, and not someone who owns a team. */
export function deleteUser(userId: number): Promise<void> {
  return apiFetch<void>(`/users/${userId}`, { method: 'DELETE' })
}

/** Mirrors backend role_rules: never Auctioneer and Bidder together, at least one role. */
export function roleProblem(roles: readonly Role[]): string | null {
  if (roles.length === 0) return 'Pick at least one role.'
  if (roles.includes('auctioneer') && roles.includes('bidder')) {
    return 'A user cannot be both Auctioneer and Bidder.'
  }
  return null
}
