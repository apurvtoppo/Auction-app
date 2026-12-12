import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { errorText } from '../../api/errors'
import {
  getPlayerOrder,
  updatePlayerOrder,
  type OrderGroup,
  type OrderGroupBy,
  type OrderWithin,
  type PlayerOrder,
  type PlayerOrderUpdate,
} from '../../api/playerOrder'
import { SKINS, type SkinName } from './skins'
import { TierPlanEditor } from './TierPlanEditor'

const GROUP_BY: { id: OrderGroupBy; label: string }[] = [
  { id: 'none', label: 'No groups' },
  { id: 'tier', label: 'By tier' },
  { id: 'category', label: 'By category' },
]
const WITHIN: { id: OrderWithin; label: string }[] = [
  { id: 'entry', label: 'Entry order' },
  { id: 'random', label: 'Random' },
]

function groupTitle(order: PlayerOrder, name: string, group?: OrderGroup): string {
  if (group && group.block !== null) {
    const block = order.blocks[group.block - 1]
    const how = block?.pick === 'manual' ? 'hand-picked' : 'random'
    return `Block ${group.block} · Tier ${name} · ${how}`
  }
  if (order.group_by === 'none') return 'All players'
  if (!name) return order.group_by === 'tier' ? 'No tier' : 'No category'
  return order.group_by === 'tier' ? `Tier ${name}` : name
}

/**
 * Admin and auctioneer: how players come up in the first round. First an optional tier plan
 * (blocks of N players from a tier, random or hand-picked) and a total number of players;
 * then everyone else, grouped by tier or category, in entry order or random inside each group.
 * The preview is the server's own order, so it is exactly what Show next player will do.
 */
export function PlayerOrderCard({ auctionId, skin, refreshKey }: { auctionId: number; skin: SkinName; refreshKey?: string }) {
  const s = SKINS[skin]
  const queryClient = useQueryClient()
  const key = ['player-order', auctionId]
  const order = useQuery({ queryKey: key, queryFn: () => getPlayerOrder(auctionId), refetchInterval: 10_000 })
  const save = useMutation({
    mutationFn: (body: PlayerOrderUpdate) => updatePlayerOrder(auctionId, body),
    onSuccess: (data) => queryClient.setQueryData(key, data),
  })

  useEffect(() => {
    if (refreshKey !== undefined) void queryClient.invalidateQueries({ queryKey: ['player-order', auctionId] })
  }, [refreshKey, auctionId, queryClient])

  const chip = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-sm font-semibold disabled:opacity-50 ${on ? s.button : `${s.chip} hover:opacity-90`}`

  if (order.isPending) return <section className={`${s.panel} p-4 ${s.muted}`}>Loading player order…</section>
  if (order.isError)
    return (
      <section className={`${s.panel} p-4`}>
        <p className="rounded-lg bg-red-100 px-3 py-2 text-sm text-red-900">Player order: {errorText(order.error)}</p>
      </section>
    )

  const o = order.data
  const named = o.upcoming.filter((g) => g.block === null).map((g) => g.name).filter(Boolean)
  const hasBlocks = o.blocks.length > 0
  const move = (index: number, by: -1 | 1) => {
    const next = [...named]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    save.mutate({ groups: next })
  }
  const left = o.upcoming.reduce((n, g) => n + g.players.length, 0)

  return (
    <section className={`${s.panel} space-y-4 p-4`} aria-label="Player order">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`font-display text-lg font-extrabold ${s.heading}`}>Player order</h2>
        <span className={`text-xs ${s.muted}`}>
          {left} to come · {o.done_count} done{o.left_out.length > 0 && ` · ${o.left_out.length} left out`}
        </span>
      </div>

      <TierPlanEditor order={o} skin={skin} saving={save.isPending} onSave={(body) => save.mutate(body)} />

      <div className="space-y-3">
        {hasBlocks && <h3 className={`text-sm font-bold uppercase tracking-wide ${s.heading}`}>Then everyone else</h3>}
        <div role="group" aria-label="Group players" className="flex flex-wrap gap-1.5">
          {GROUP_BY.map((g) => (
            <button key={g.id} type="button" aria-pressed={o.group_by === g.id} disabled={save.isPending} className={chip(o.group_by === g.id)} onClick={() => save.mutate({ group_by: g.id })}>
              {g.label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Order inside each group" className="flex flex-wrap items-center gap-1.5">
          {WITHIN.map((w) => (
            <button key={w.id} type="button" aria-pressed={o.within === w.id} disabled={save.isPending} className={chip(o.within === w.id)} onClick={() => save.mutate({ within: w.id })}>
              {w.label}
            </button>
          ))}
          {(o.within === 'random' || o.blocks.some((b) => b.pick === 'random')) && (
            <button type="button" disabled={save.isPending} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${s.ghostButton}`} onClick={() => save.mutate({ reshuffle: true })}>
              🔀 Shuffle again
            </button>
          )}
        </div>
        <p className={`text-sm ${s.muted}`}>Changes apply from the next “Show next player”.</p>
      </div>

      {save.isError && (
        <p role="alert" className="rounded-lg bg-red-100 px-3 py-2 text-sm font-medium text-red-900">
          {errorText(save.error)}
        </p>
      )}

      {left === 0 ? (
        <p className={s.muted}>Every player has been up once.</p>
      ) : (
        <ol className="max-h-96 space-y-3 overflow-y-auto pr-1" aria-label="Coming up">
          {o.upcoming.map((g) => {
            const index = g.block === null ? named.indexOf(g.name) : -1
            return (
              <li key={`${g.block ?? 'rest'}-${g.name || '(none)'}`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`text-sm font-bold uppercase tracking-wide ${s.heading}`}>
                    {groupTitle(o, g.name, g)} <span className={`font-medium normal-case ${s.muted}`}>· {g.players.length}</span>
                  </h3>
                  {g.block === null && o.group_by !== 'none' && g.name && named.length > 1 && (
                    <span className="flex gap-1">
                      <button type="button" aria-label={`Move ${groupTitle(o, g.name)} earlier`} disabled={index === 0 || save.isPending} className={`rounded-md px-2 py-0.5 disabled:opacity-30 ${s.ghostButton}`} onClick={() => move(index, -1)}>
                        ↑
                      </button>
                      <button type="button" aria-label={`Move ${groupTitle(o, g.name)} later`} disabled={index === named.length - 1 || save.isPending} className={`rounded-md px-2 py-0.5 disabled:opacity-30 ${s.ghostButton}`} onClick={() => move(index, 1)}>
                        ↓
                      </button>
                    </span>
                  )}
                </div>
                <ol className={`mt-1 flex flex-wrap gap-1.5 text-sm`}>
                  {g.players.map((p) => (
                    <li key={p.id} className={`rounded-md px-2 py-0.5 ${s.chip}`}>
                      {p.name}
                    </li>
                  ))}
                </ol>
              </li>
            )
          })}
        </ol>
      )}
      {o.left_out.length > 0 && (
        <div>
          <h3 className={`text-sm font-bold uppercase tracking-wide ${s.heading}`}>
            Not in this auction <span className={`font-medium normal-case ${s.muted}`}>· {o.left_out.length}</span>
          </h3>
          <ol className={`mt-1 flex flex-wrap gap-1.5 text-sm ${s.muted}`}>
            {o.left_out.map((p) => (
              <li key={p.id} className="rounded-md border border-dashed border-current/40 px-2 py-0.5 line-through decoration-current/40">
                {p.name}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
