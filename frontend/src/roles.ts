import type { Role } from './api/types'

export interface RoleInfo {
  label: string
  path: string
  blurb: string
  emoji: string
}

export const ROLE_INFO: Record<Role, RoleInfo> = {
  admin: { label: 'Admin', path: '/admin', blurb: 'Set up auctions, players, teams and users', emoji: '🛠️' },
  auctioneer: { label: 'Auctioneer', path: '/auctioneer', blurb: 'Run the stage and call the bids', emoji: '🔨' },
  bidder: { label: 'Bidder', path: '/bidder', blurb: 'Bid for your team from your phone', emoji: '🙋' },
  spectator: { label: 'Spectator', path: '/spectator', blurb: 'Watch the auction live and chat', emoji: '👀' },
}

/** Where to send a user straight after login. */
export function homePathFor(roles: readonly Role[]): string {
  if (roles.length === 1) return ROLE_INFO[roles[0]].path
  return roles.length === 0 ? '/login' : '/choose'
}
