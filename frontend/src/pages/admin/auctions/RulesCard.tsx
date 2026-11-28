import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'

import { errorText } from '../../../api/errors'
import { THEMES, THEME_LABELS, updateRules, type AuctionRules, type RulesUpdate } from '../../../api/setup'
import { themeOf } from '../../../themes/themes'
import { ErrorNote } from '../ErrorNote'
import { buildRulesUpdate, draftFrom, newTierKey, type Draft, type TierRow } from './rulesForm'
import { card, inputClass, labelClass, primaryButton, secondaryButton, selectClass } from '../ui'

/** Admin: the auction's rules (SPEC.md section 4), grouped into points, squad, timer and look. */
export function RulesCard({ auction, hasTeams }: { auction: AuctionRules; hasTeams: boolean }) {
  const queryClient = useQueryClient()
  const [d, setD] = useState<Draft>(() => draftFrom(auction))
  const [localError, setLocalError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const draft = auction.status === 'draft'
  const ended = auction.status === 'completed'

  const save = useMutation({
    mutationFn: (body: RulesUpdate) => updateRules(auction.id, body),
    onSuccess: (updated) => {
      setD(draftFrom(updated))
      setSaved(true)
      void queryClient.invalidateQueries({ queryKey: ['setup', auction.id] })
      void queryClient.invalidateQueries({ queryKey: ['auctions'] })
    },
  })

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false)
    setD((prev) => ({ ...prev, [key]: value }))
  }
  const setTier = (key: number, patch: Partial<TierRow>) =>
    set('tiers', d.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)))

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const result = buildRulesUpdate(auction, d)
    if (typeof result === 'string') {
      setLocalError(result)
      return
    }
    setLocalError(null)
    if (Object.keys(result).length === 0) {
      setSaved(true)
      return
    }
    save.mutate(result)
  }

  return (
    <form onSubmit={onSubmit} className={`${card} space-y-5 self-start`} aria-label="Auction rules">
      <h3 className="font-display text-lg font-bold">Rules</h3>

      <Group title="Points">
        <NumberField label="Starting points per team" value={d.startingPoints} disabled={!draft} onChange={(v) => set('startingPoints', v)} />
        {hasTeams && draft && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={d.applyToTeams} onChange={(e) => set('applyToTeams', e.target.checked)} />
            Also set every existing team to this amount
          </label>
        )}
        <NumberField label="Bid increment (points)" value={d.increment} disabled={ended} onChange={(v) => set('increment', v)} />
      </Group>

      <Group title="Squad">
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Min players per team" value={d.minPlayers} disabled={!draft} onChange={(v) => set('minPlayers', v)} />
          <NumberField label="Max players per team" value={d.maxPlayers} disabled={!draft} onChange={(v) => set('maxPlayers', v)} />
        </div>
        <fieldset disabled={!draft} className="space-y-2">
          <legend className={labelClass}>Max players per tier per team</legend>
          {d.tiers.length === 0 && <p className="text-sm text-slate-500">No tiers. Any tier from the import is allowed, with no limit.</p>}
          {d.tiers.map((t, i) => (
            <div key={t.key} className="flex items-center gap-2">
              <input aria-label={`Tier ${i + 1} name`} className={inputClass} value={t.name} maxLength={30} placeholder="A" onChange={(e) => setTier(t.key, { name: e.target.value })} />
              <input aria-label={`Tier ${i + 1} limit`} className={`${inputClass} w-24`} inputMode="numeric" value={t.limit} onChange={(e) => setTier(t.key, { limit: e.target.value })} />
              <button type="button" className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-red-700" aria-label={`Remove tier ${t.name || i + 1}`} onClick={() => set('tiers', d.tiers.filter((x) => x.key !== t.key))}>
                ✕
              </button>
            </div>
          ))}
          <button type="button" className={`${secondaryButton} px-3 py-1.5 text-sm`} onClick={() => set('tiers', [...d.tiers, { key: newTierKey(), name: '', limit: '2' }])}>
            + Add tier
          </button>
        </fieldset>
      </Group>

      <Group title="Timer">
        <Toggle label="Use a timer for each player" checked={d.timerEnabled} disabled={ended} onChange={(v) => set('timerEnabled', v)} />
        <p className="text-sm text-slate-500">
          {d.timerEnabled ? 'The server runs the clock. The auctioneer still presses Sell player.' : 'Manual: bidding ends with Going 1, 2, 3 and Sell player.'}
        </p>
        {d.timerEnabled && (
          <>
            <NumberField label="Seconds per player" value={d.timerSeconds} disabled={ended} onChange={(v) => set('timerSeconds', v)} />
            <Toggle label="Reset the clock when a bid lands late" checked={d.lateReset} disabled={ended} onChange={(v) => set('lateReset', v)} />
            {d.lateReset && <NumberField label="Reset to (seconds)" value={d.lateResetSeconds} disabled={ended} onChange={(v) => set('lateResetSeconds', v)} />}
          </>
        )}
      </Group>

      <Group title="Look">
        <div>
          <label htmlFor="rules-name" className={labelClass}>
            Auction name
          </label>
          <input id="rules-name" className={`${inputClass} mt-1`} value={d.name} maxLength={120} disabled={ended} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div>
          <label htmlFor="rules-theme" className={labelClass}>
            Theme
          </label>
          <select id="rules-theme" className={`${selectClass} mt-1`} value={d.theme} disabled={ended} onChange={(e) => set('theme', e.target.value)}>
            {THEMES.map((t) => (
              <option key={t} value={t}>
                {THEME_LABELS[t]}
              </option>
            ))}
          </select>
          <p className="mt-1 text-sm text-slate-500">{themeOf(d.theme).blurb} The auctioneer, bidder and spectator screens follow it live.</p>
        </div>
        <Toggle label="Play sounds (SOLD, Going and the last 5 seconds)" checked={d.soundsEnabled} disabled={ended} onChange={(v) => set('soundsEnabled', v)} />
        <p className="text-sm text-slate-500">Each person can still mute their own device.</p>
      </Group>

      {localError && <ErrorNote>{localError}</ErrorNote>}
      {save.isError && <ErrorNote>{errorText(save.error)}</ErrorNote>}
      <div className="flex items-center gap-3">
        <button type="submit" className={primaryButton} disabled={ended || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save rules'}
        </button>
        {saved && !save.isPending && (
          <span role="status" className="text-sm font-medium text-emerald-700">
            Saved
          </span>
        )}
      </div>
    </form>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-slate-100 pt-4 first-of-type:border-0 first-of-type:pt-0">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h4>
      {children}
    </section>
  )
}

function NumberField({ label, value, disabled, onChange }: { label: string; value: string; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <input className={`${inputClass} mt-1`} inputMode="numeric" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
      <input type="checkbox" role="switch" className="size-4 accent-indigo-600" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}
