// Mirrors backend/app/schemas/user.py. Keep the two in step.

export const ROLES = ['admin', 'auctioneer', 'bidder', 'spectator'] as const
export type Role = (typeof ROLES)[number]

export interface User {
  id: number
  username: string
  display_name: string
  roles: Role[]
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  user: User
}
