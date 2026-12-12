import { useMemo, useState } from 'react'

import type { OrderBlockInput, OrderPick, OrderPlayer, PlayerOrder, PlayerOrderUpdate } from '../../api/playerOrder'
import { SKINS, type SkinName } from './skins'

const PICKS: { id: OrderPick; label: string }[] = [
  { id: 'random', label: '🎲 Random' },
  { id: 'manual', label: '✋ Hand-pick' },
]

/** A typed number, or 0 while the box is empty (Save waits for a real number). */
function whole(value: string): number {
  return Math.max(0, Math.min(9999, Math.floor(Number(value) || 0)))
}

function sameTier(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/**
 * The tier plan (SPEC 4.8): blocks of players that come up first, in order, e.g. "tier B,
 * 5 players at random; then tier A, 10 hand-picked". Also how many players the first round
 * has. Edited as a draft and saved in one go, so the preview never jumps while typing.
 */
export function TierPlanEditor({
  order,
  skin,
  saving,
  onSave,
}: {
  order: PlayerOrder
  skin: SkinName
  saving: boolean
  onSave: (body: PlayerOrderUpdate) => void
}) {
  const s = SKINS[skin]
  const saved = useMemo(
    () => ({
      blocks: order.blocks.map(({ tier, count, pick, player_ids }) => ({ tier, count, pick, player_ids })),
      total: order.total,
    }),
    [order.blocks, order.total],
  )
  const savedKey = JSON.stringify(saved)
  const [draft, setDraft] = useState<{ key: string; blocks: OrderBlockInput[]; total: number | null }>({ key: savedKey, ...saved })
  // A new answer from the server (saved here or by someone else) replaces an untouched draft.
  const current = draft.key === savedKey ? draft : { key: savedKey, ...saved }
  const { blocks, total } = current
  const dirty = JSON.stringify({ blocks, total }) !== savedKey
  const set = (next: Partial<{ blocks: OrderBlockInput[]; total: number | null }>) => setDraft({ ...current, ...next })

  // Players still to come (the hand-pick choices) and how many each tier has.
  const pending: OrderPlayer[] = useMemo(
    () => [...order.upcoming.flatMap((g) => g.players), ...order.left_out],
    [order.upcoming, order.left_out],
  )
  const tiers = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of pending) if (p.tier.trim()) counts.set(p.tier.trim(), (counts.get(p.tier.trim()) ?? 0) + 1)
    for (const b of blocks) if (![...counts.keys()].some((t) => sameTier(t, b.tier))) counts.set(b.tier, 0)
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
  }, [pending, blocks])
  const names = new Map(pending.map((p) => [p.id, p.name]))
  const picked = new Set(blocks.flatMap((b) => (b.pick === 'manual' ? b.player_ids : [])))

  const change = (index: number, patch: Partial<OrderBlockInput>) =>
    set({ blocks: blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)) })
  const move = (index: number, by: -1 | 1) => {
    const next = [...blocks]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    set({ blocks: next })
  }
  const addBlock = () => {
    const used = new Set(blocks.map((b) => b.tier.toLowerCase()))
    const tier = tiers.find(([t]) => !used.has(t.toLowerCase()))?.[0] ?? tiers[0]?.[0] ?? ''
    set({ blocks: [...blocks, { tier, count: 5, pick: 'random', player_ids: [] }] })
  }
  const emptyPick = blocks.findIndex((b) => b.pick === 'manual' && b.player_ids.length === 0)
  const noCount = blocks.findIndex((b) => b.pick === 'random' && b.count < 1)
  const problem =
    emptyPick >= 0
      ? `Pick at least one player for block ${emptyPick + 1}.`
      : noCount >= 0
        ? `Type how many players block ${noCount + 1} has.`
        : total === 0
          ? 'Type the number of players in this auction.'
          : null
  const planned = blocks.reduce((n, b) => n + (b.pick === 'manual' ? b.player_ids.length : b.count), 0)

  const chip = (on: boolean) =>
    `rounded-full px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${on ? s.button : `${s.chip} hover:opacity-90`}`
  const field = `rounded-lg border px-2 py-1 text-sm outline-none ${s.input}`

  return (
    <div className={`space-y-3 rounded-xl border p-3 ${s.row}`} aria-label="Tier plan">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className={`text-sm font-bold uppercase tracking-wide ${s.heading}`}>
          Tier plan <span className={`font-medium normal-case ${s.muted}`}>· runs first</span>
        </h3>
        {blocks.length > 0 && <span className={`text-xs ${s.muted}`}>{planned} players in {blocks.length} blocks</span>}
      </div>

      {blocks.length === 0 && (
        <p className={`text-sm ${s.muted}`}>
          No tier blocks. Add one to choose which tier comes first and how many of its players.
        </p>
      )}

      <ol className="space-y-2">
        {blocks.map((b, i) => {
          const have = tiers.find(([t]) => sameTier(t, b.tier))?.[1] ?? 0
          const found = order.blocks[i] && !dirty ? order.blocks[i].found : null
          const choices = pending.filter((p) => sameTier(p.tier, b.tier) && !picked.has(p.id))
          return (
            <li key={i} className={`rounded-lg p-2 ${s.chip}`} aria-label={`Block ${i + 1}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-current/15 text-xs font-extrabold">{i + 1}</span>
                <label className="flex items-center gap-1 text-sm">
                  <span className="sr-only">Tier for block {i + 1}</span>
                  <select
                    value={tiers.find(([t]) => sameTier(t, b.tier))?.[0] ?? b.tier}
                    onChange={(e) => change(i, { tier: e.target.value, player_ids: [] })}
                    className={field}
                  >
                    {tiers.map(([t, n]) => (
                      <option key={t} value={t}>
                        Tier {t} ({n})
                      </option>
                    ))}
                  </select>
                </label>
                {b.pick === 'random' ? (
                  <label className="flex items-center gap-1 text-sm">
                    <input
                      type="number"
                      min={1}
                      max={9999}
                      aria-label={`Players from block ${i + 1}`}
                      value={b.count || ''}
                      onChange={(e) => change(i, { count: whole(e.target.value) })}
                      className={`${field} w-16 tabular-nums`}
                    />
                    players
                  </label>
                ) : (
                  <span className="text-sm font-semibold tabular-nums">{b.player_ids.length} picked</span>
                )}
                <span role="group" aria-label={`How block ${i + 1} is picked`} className="flex gap-1">
                  {PICKS.map((p) => (
                    <button key={p.id} type="button" aria-pressed={b.pick === p.id} className={chip(b.pick === p.id)} onClick={() => change(i, { pick: p.id, player_ids: [] })}>
                      {p.label}
                    </button>
                  ))}
                </span>
                <span className="ml-auto flex gap-0.5">
                  <button type="button" aria-label={`Move block ${i + 1} earlier`} disabled={i === 0} className={`rounded-md px-2 py-0.5 disabled:opacity-30 ${s.ghostButton}`} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" aria-label={`Move block ${i + 1} later`} disabled={i === blocks.length - 1} className={`rounded-md px-2 py-0.5 disabled:opacity-30 ${s.ghostButton}`} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button type="button" aria-label={`Remove block ${i + 1}`} className={`rounded-md px-2 py-0.5 ${s.ghostButton}`} onClick={() => set({ blocks: blocks.filter((_, j) => j !== i) })}>
                    ✕
                  </button>
                </span>
              </div>

              {b.pick === 'random' && found !== null && found < b.count && (
                <p className="mt-1 text-xs font-semibold">
                  ⚠ Only {found} tier {b.tier} {found === 1 ? 'player is' : 'players are'} free for this block.
                </p>
              )}
              {b.pick === 'random' && found === null && b.count > have && (
                <p className="mt-1 text-xs font-semibold">⚠ Tier {b.tier} has {have} players still to come.</p>
              )}

              {b.pick === 'manual' && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {b.player_ids.map((id, n) => (
                    <span key={id} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm ${s.button}`}>
                      <span className="tabular-nums opacity-75">{n + 1}.</span> {names.get(id) ?? `Player ${id}`}
                      <button type="button" aria-label={`Remove ${names.get(id) ?? id}`} className="ml-0.5 opacity-80 hover:opacity-100" onClick={() => change(i, { player_ids: b.player_ids.filter((x) => x !== id) })}>
                        ×
                      </button>
                    </span>
                  ))}
                  {choices.length > 0 && (
                    <select
                      aria-label={`Add a player to block ${i + 1}`}
                      value=""
                      onChange={(e) => e.target.value && change(i, { player_ids: [...b.player_ids, Number(e.target.value)] })}
                      className={field}
                    >
                      <option value="">+ Add a tier {b.tier} player…</option>
                      {choices.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.category ? ` · ${p.category}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  {b.player_ids.length === 0 && choices.length === 0 && <span className="text-xs">No tier {b.tier} players left to pick.</span>}
                </div>
              )}
            </li>
          )
        })}
      </ol>

      <button type="button" disabled={tiers.length === 0} className={`rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-40 ${s.ghostButton}`} onClick={addBlock}>
        + Add tier block
      </button>

      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <legend className={`mb-1 font-semibold ${s.heading}`}>Players in this auction</legend>
        <label className="flex items-center gap-1.5">
          <input type="radio" name="order-total" checked={total === null} onChange={() => set({ total: null })} />
          All {order.player_count}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" name="order-total" checked={total !== null} onChange={() => set({ total: total ?? Math.max(1, planned || order.player_count) })} />
          Only the first
          <input
            type="number"
            min={1}
            max={9999}
            aria-label="Number of players in this auction"
            disabled={total === null}
            value={total || ''}
            onChange={(e) => set({ total: whole(e.target.value) })}
            className={`${field} w-20 tabular-nums disabled:opacity-50`}
          />
        </label>
      </fieldset>

      {dirty && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving || problem !== null}
            className={`rounded-lg px-4 py-1.5 text-sm font-bold disabled:opacity-50 ${s.button}`}
            onClick={() => onSave({ blocks, total })}
          >
            Save plan
          </button>
          <button type="button" disabled={saving} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${s.ghostButton}`} onClick={() => setDraft({ key: savedKey, ...saved })}>
            Discard
          </button>
          <span className={`text-xs ${s.muted}`}>{problem ?? 'Unsaved changes'}</span>
        </div>
      )}
    </div>
  )
}
