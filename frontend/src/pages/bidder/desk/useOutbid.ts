import { useState } from 'react'

import type { LiveState } from '../../../api/realtime'

/** True right after another team beat this team's bid, until this team bids again. */
export function useOutbid(live: LiveState, teamId: number | null): boolean {
  const playerId = live.player?.id ?? null
  const leader = live.high_bid?.team_id ?? null
  const [seen, setSeen] = useState({ playerId, leader })
  const [outbid, setOutbid] = useState(false)

  // Adjust state while rendering when the leader or the player changes (no effect needed).
  if (seen.playerId !== playerId || seen.leader !== leader) {
    const samePlayer = seen.playerId === playerId
    setSeen({ playerId, leader })
    if (!samePlayer || leader === teamId) setOutbid(false)
    else if (teamId !== null && seen.leader === teamId && leader !== null) setOutbid(true)
  }
  return outbid
}
