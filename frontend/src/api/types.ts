// Mirrors backend/app/schemas/user.py. Keep the two in step.

export const ROLES = ['admin', 'auctioneer', 'bidder', 'spectator'] as const
export type Role = (typeof ROLES)[number]

export interface User {
  id: number
  username: string
  display_name: string
  roles: Role[]
  email?: string | null
  /** False for spectators who signed up themselves; staff roles need a PIN. */
  has_pin?: boolean
  google_linked?: boolean
}

/** Roles that log in with a PIN. Spectators never need one. */
export const PIN_ROLES: readonly Role[] = ['admin', 'auctioneer', 'bidder']

export function needsPin(roles: readonly Role[]): boolean {
  return roles.some((r) => PIN_ROLES.includes(r))
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  user: User
}
