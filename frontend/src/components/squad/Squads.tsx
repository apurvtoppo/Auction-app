import { useEffect, useRef, useState } from 'react'

import type { LiveState } from '../../api/realtime'
import type { Team } from '../../api/setup'
import { SKINS, type SkinName } from '../live/skins'
import { SquadPitch } from './SquadPitch'

/** Tabs to flip the squad pitch between teams. */
function TeamTabs({ teams, selected, mineId, onSelect }: { teams: Team[]; selected: number; mineId: number | null; onSelect: (id: number) => void }) {
  return (
    <div role="tablist" aria-label="Whose squad" className="mt-2 flex flex-wrap gap-1.5">
      {teams.map((t) => {
        const on = t.id === selected
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onSelect(t.id)}
            className={`flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
              on ? 'border-emerald-900 bg-emerald-900 text-white' : 'border-emerald-200 bg-white text-emerald-900 hover:bg-emerald-50'
            }`}
          >
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.colour }} />
            <span className="truncate">{t.id === mineId ? 'Mine' : t.name}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * The bidder's squad pitch with tabs for every other team, so they can plan bids against
 * rivals' squads (SPEC 6.1). Only their own team's formation can be changed.
 */
export function SquadViewer({ live, myTeam }: { live: LiveState; myTeam: Team }) {
  const [selected, setSelected] = useState(myTeam.id)
  const others = live.teams.filter((t) => t.id !== myTeam.id)
  const shown = selected === myTeam.id ? myTeam : (others.find((t) => t.id === selected) ?? myTeam)
  const mine = shown.id === myTeam.id
  const tabs = others.length > 0 ? <TeamTabs teams={[myTeam, ...others]} selected={shown.id} mineId={myTeam.id} onSelect={setSelected} /> : undefined
  return <SquadPitch live={live} team={shown} editable={mine} tabs={tabs} />
}

/** Every team's squad pitch side by side (auctioneer, spectators, and bidders on a phone). */
export function AllSquads({ live }: { live: LiveState }) {
  if (live.teams.length === 0) return <p className="text-sm">No teams yet.</p>
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(19rem, 1fr))' }}>
      {live.teams.map((t) => (
        <SquadPitch key={t.id} live={live} team={t} />
      ))}
    </div>
  )
}

const OVERLAY_BG: Record<SkinName, string> = {
  stage: 'bg-zinc-900',
  bidder: 'bg-slate-100',
  broadcast: 'bg-indigo-950',
  panel: 'bg-slate-100',
}

/** A "Squads" button for the top bar: opens every team's squad pitch over the live screen. */
export function SquadsButton({ live, skin }: { live: LiveState | null; skin: SkinName }) {
  const [open, setOpen] = useState(false)
  if (!live) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="rounded-md border border-current/30 px-3 py-1 font-medium hover:bg-current/10"
      >
        Squads
      </button>
      {open && <SquadsOverlay live={live} skin={skin} onClose={() => setOpen(false)} />}
    </>
  )
}

function SquadsOverlay({ live, skin, onClose }: { live: LiveState; skin: SkinName; onClose: () => void }) {
  const s = SKINS[skin]
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button type="button" aria-label="Close squads" tabIndex={-1} className="absolute inset-0 bg-black/50" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="squads-title"
        className={`relative flex h-full w-full max-w-6xl flex-col overflow-hidden text-left text-base shadow-2xl sm:rounded-l-2xl ${OVERLAY_BG[skin]}`}
      >
        <header className={`flex items-center justify-between gap-3 border-b px-5 py-4 ${s.row}`}>
          <div>
            <h2 id="squads-title" className={`font-display text-2xl font-extrabold ${s.heading}`}>
              Squads
            </h2>
            <p className={`text-sm ${s.muted}`}>Every team's players in their formation, updated live</p>
          </div>
          <button ref={close} type="button" onClick={onClose} className={`rounded-lg px-3 py-1.5 font-semibold ${s.ghostButton}`}>
            Close
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <AllSquads live={live} />
        </div>
      </section>
    </div>
  )
}
