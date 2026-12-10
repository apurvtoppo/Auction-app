import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'

import { errorText } from '../../api/errors'
import { updateBiddingSettings, type BiddingSettings } from '../../api/live'
import type { LiveState } from '../../api/realtime'
import { settingsLocked } from './controls'
import { SKINS, type SkinName } from './skins'

/**
 * Increment and clock length for the auctioneer (and admin). Every player is on the clock
 * (60 seconds by default) and every bid restarts it. They change between players
 * only; every screen picks up the new values from the server's broadcast.
 */
export function BiddingSettingsForm({ live, skin }: { live: LiveState; skin: SkinName }) {
  const s = SKINS[skin]
  const [increment, setIncrement] = useState(String(live.increment))
  const [seconds, setSeconds] = useState(String(live.timer_seconds))
  const [saved, setSaved] = useState(false)
  const locked = settingsLocked(live)

  const save = useMutation({
    mutationFn: (body: BiddingSettings) => updateBiddingSettings(live.auction_id, body),
    onSuccess: () => setSaved(true),
  })

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    save.mutate({ increment: Number(increment), timer_seconds: Number(seconds) })
  }

  const field = `w-24 rounded-lg border px-3 py-2 text-base tabular-nums outline-none disabled:opacity-50 ${s.input}`
  return (
    <form onSubmit={onSubmit} className={`${s.panel} space-y-3 p-4`} aria-label="Increment and timer">
      <div className="flex items-center justify-between gap-2">
        <h2 className={`font-display text-lg font-extrabold ${s.heading}`}>Increment and timer</h2>
        <span className={`text-xs ${s.muted}`}>
          Now: +{live.increment} · {live.timer_seconds} s clock, every bid restarts it
        </span>
      </div>
      <fieldset disabled={locked} className="flex flex-wrap items-end gap-4">
        <label className={`text-sm font-medium ${s.muted}`}>
          Increment
          <input className={`mt-1 block ${field}`} type="number" min={1} value={increment} onChange={(e) => setIncrement(e.target.value)} />
        </label>
        <label className={`text-sm font-medium ${s.muted}`}>
          Seconds per player
          <input className={`mt-1 block ${field}`} type="number" min={5} max={600} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
        </label>
        <button type="submit" className={`rounded-lg px-4 py-2 font-semibold disabled:opacity-50 ${s.button}`} disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
      </fieldset>
      {locked && live.status !== 'completed' && <p className={`text-sm ${s.muted}`}>You can change these between players.</p>}
      {save.isError && (
        <p role="alert" className="rounded-lg bg-red-100 px-3 py-2 text-sm font-medium text-red-900">
          {errorText(save.error)}
        </p>
      )}
      {saved && !save.isPending && !save.isError && <p className={`text-sm ${s.muted}`}>Saved. Every screen has the new settings.</p>}
    </form>
  )
}
