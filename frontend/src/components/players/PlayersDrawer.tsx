import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { errorText } from '../../api/errors'
import { playerList } from '../../api/players'
import { SKINS, type SkinName } from '../live/skins'
import { PlayerTable } from './PlayerTable'

/**
 * A "Players" button for the top bar of the auctioneer, bidder and spectator screens. It opens a side
 * panel with every player in the auction, refreshed every few seconds while open, without
 * leaving the live screen.
 */
export function PlayersButton({ auctionId, skin }: { auctionId: number | null; skin: SkinName }) {
  const [open, setOpen] = useState(false)
  if (auctionId === null) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="rounded-md border border-current/30 px-3 py-1 font-medium hover:bg-current/10"
      >
        Players
      </button>
      {open && <PlayersDrawer auctionId={auctionId} skin={skin} onClose={() => setOpen(false)} />}
    </>
  )
}

// Opaque versions of each skin's panel colour, so the list reads well over the live screen.
const DRAWER_BG: Record<SkinName, string> = {
  stage: 'bg-zinc-900 border-l border-zinc-700',
  bidder: 'bg-white',
  broadcast: 'bg-indigo-950 border-l border-white/10',
  panel: 'bg-white',
}

function PlayersDrawer({ auctionId, skin, onClose }: { auctionId: number; skin: SkinName; onClose: () => void }) {
  const s = SKINS[skin]
  const close = useRef<HTMLButtonElement>(null)
  const list = useQuery({
    queryKey: ['player-list', auctionId],
    queryFn: () => playerList(auctionId),
    refetchInterval: 5000,
  })

  useEffect(() => {
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button type="button" aria-label="Close players" tabIndex={-1} className="absolute inset-0 bg-black/50" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="players-title"
        className={`relative flex h-full w-full max-w-xl flex-col overflow-hidden text-left text-base shadow-2xl sm:rounded-l-2xl ${DRAWER_BG[skin]}`}
      >
        <header className={`flex items-center justify-between gap-3 border-b px-5 py-4 ${s.row}`}>
          <div>
            <h2 id="players-title" className={`font-display text-2xl font-extrabold ${s.heading}`}>
              Players
            </h2>
            {list.data && <p className={`text-sm ${s.muted}`}>{list.data.auction.name}</p>}
          </div>
          <button ref={close} type="button" onClick={onClose} className={`rounded-lg px-3 py-1.5 font-semibold ${s.ghostButton}`}>
            Close
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {list.isPending && <p className={s.muted}>Loading players…</p>}
          {list.isError && (
            <p role="alert" className="rounded-lg bg-red-100 px-3 py-2 text-red-900">
              {errorText(list.error)}
            </p>
          )}
          {list.data && <PlayerTable players={list.data.players} skin={skin} />}
        </div>
      </section>
    </div>
  )
}
