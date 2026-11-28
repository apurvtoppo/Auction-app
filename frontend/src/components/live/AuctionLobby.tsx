import { useQuery } from '@tanstack/react-query'
import { Link, Navigate } from 'react-router-dom'

import { errorText } from '../../api/errors'
import { lobbyAuctions } from '../../api/live'
import type { AuctionStatus } from '../../api/realtime'
import { SKINS, type SkinName } from './skins'

const STATUS_WORD: Record<AuctionStatus, string> = {
  draft: 'Not started',
  live: 'Live now',
  paused: 'Paused',
  completed: 'Finished',
}

/** Pick an auction to open. With only one auction, open it straight away. */
export function AuctionLobby({ basePath, skin, intro }: { basePath: string; skin: SkinName; intro: string }) {
  const s = SKINS[skin]
  const auctions = useQuery({ queryKey: ['lobby'], queryFn: lobbyAuctions })
  if (auctions.data?.length === 1) return <Navigate to={`${basePath}/${auctions.data[0].id}`} replace />
  return (
    <div className={`${s.panel} mx-auto max-w-xl p-5`}>
      <h2 className={`font-display text-2xl font-extrabold ${s.heading}`}>Pick an auction</h2>
      <p className={`mt-1 ${s.muted}`}>{intro}</p>
      {auctions.isPending && <p className={`mt-4 ${s.muted}`}>Loading auctions…</p>}
      {auctions.isError && (
        <p role="alert" className="mt-4 rounded-lg bg-red-100 px-3 py-2 text-red-900">
          {errorText(auctions.error)}
        </p>
      )}
      {auctions.data?.length === 0 && <p className={`mt-4 ${s.muted}`}>There are no auctions yet.</p>}
      <ul className="mt-4 space-y-2">
        {auctions.data?.map((a) => (
          <li key={a.id}>
            <Link
              to={`${basePath}/${a.id}`}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 font-semibold ${s.row} ${s.ghostButton}`}
            >
              <span className={s.heading}>{a.name}</span>
              <span className={`text-sm ${s.muted}`}>{STATUS_WORD[a.status]} →</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
