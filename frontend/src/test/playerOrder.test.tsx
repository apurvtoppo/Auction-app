import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PlayerOrder } from '../api/playerOrder'
import { PlayerOrderCard } from '../components/live/PlayerOrderCard'

const p = (id: number, name: string, tier: string) => ({ id, name, tier, category: '', base_points: 50, status: 'available' as const })

const byTier: PlayerOrder = {
  group_by: 'tier',
  groups: ['A', 'B'],
  within: 'entry',
  upcoming: [
    { name: 'A', block: null, players: [p(1, 'Asha', 'A')] },
    { name: 'B', block: null, players: [p(2, 'Bala', 'B'), p(3, 'Chen', 'B')] },
    { name: '', block: null, players: [p(4, 'Dev', '')] },
  ],
  blocks: [],
  total: null,
  player_count: 4,
  left_out: [],
  done_count: 2,
}

function setup(responses: PlayerOrder[]) {
  const calls: { method: string; body: unknown }[] = []
  let i = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body as string) : undefined })
      const body = responses[Math.min(i++, responses.length - 1)]
      return new Response(JSON.stringify(body), { status: 200 })
    }),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PlayerOrderCard auctionId={7} skin="panel" />
    </QueryClientProvider>,
  )
  return calls
}

afterEach(() => vi.unstubAllGlobals())

describe('player order card', () => {
  it('shows the groups in play order and moves a tier later', async () => {
    const calls = setup([byTier, { ...byTier, groups: ['B', 'A'], upcoming: [byTier.upcoming[1], byTier.upcoming[0], byTier.upcoming[2]] }])
    const list = await screen.findByRole('list', { name: 'Coming up' })
    expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Tier A · 1', 'Tier B · 2', 'No tier · 1'])
    expect(screen.getByRole('button', { name: 'Move Tier A earlier' })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move Tier A later' }))
    await waitFor(() => expect(calls.at(-1)).toEqual({ method: 'PATCH', body: { groups: ['B', 'A'] } }))
    await waitFor(() => expect(within(list).getAllByRole('heading')[0]).toHaveTextContent('Tier B'))
  })

  it('switches to random and offers a reshuffle', async () => {
    const calls = setup([byTier, { ...byTier, within: 'random' }])
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('button', { name: 'Random' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Random' })).toHaveAttribute('aria-pressed', 'true'))
    expect(calls.at(-1)).toEqual({ method: 'PATCH', body: { within: 'random' } })
    await ue.click(screen.getByRole('button', { name: /Shuffle again/ }))
    await waitFor(() => expect(calls.at(-1)).toEqual({ method: 'PATCH', body: { reshuffle: true } }))
  })

  it('builds a tier plan: random block, hand-picked block and a total', async () => {
    const planned: PlayerOrder = {
      ...byTier,
      blocks: [
        { tier: 'B', count: 1, pick: 'random', player_ids: [], found: 1 },
        { tier: 'A', count: 1, pick: 'manual', player_ids: [1], found: 1 },
      ],
      total: 3,
      upcoming: [
        { name: 'B', block: 1, players: [p(3, 'Chen', 'B')] },
        { name: 'A', block: 2, players: [p(1, 'Asha', 'A')] },
        { name: 'B', block: null, players: [p(2, 'Bala', 'B')] },
      ],
      left_out: [p(4, 'Dev', '')],
    }
    const calls = setup([byTier, planned])
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('button', { name: '+ Add tier block' }))
    await ue.click(screen.getByRole('button', { name: '+ Add tier block' }))
    const second = screen.getByRole('listitem', { name: 'Block 2' })
    await ue.selectOptions(within(second).getByRole('combobox'), 'B')
    // the first block takes tier A by hand
    const first = screen.getByRole('listitem', { name: 'Block 1' })
    await ue.click(within(first).getByRole('button', { name: /Hand-pick/ }))
    expect(screen.getByRole('button', { name: 'Save plan' })).toBeDisabled()
    await ue.selectOptions(within(first).getByRole('combobox', { name: 'Add a player to block 1' }), 'Asha')
    const count = within(second).getByRole('spinbutton')
    await ue.clear(count)
    await ue.type(count, '1')
    await ue.click(screen.getByRole('button', { name: 'Move block 2 earlier' }))
    await ue.click(screen.getByRole('radio', { name: /Only the first/ }))
    const total = screen.getByRole('spinbutton', { name: 'Number of players in this auction' })
    await ue.clear(total)
    await ue.type(total, '3')
    await ue.click(screen.getByRole('button', { name: 'Save plan' }))
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        method: 'PATCH',
        body: {
          blocks: [
            { tier: 'B', count: 1, pick: 'random', player_ids: [] },
            { tier: 'A', count: 5, pick: 'manual', player_ids: [1] },
          ],
          total: 3,
        },
      }),
    )
    const list = await screen.findByRole('list', { name: 'Coming up' })
    await waitFor(() =>
      expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual([
        'Block 1 · Tier B · random · 1',
        'Block 2 · Tier A · hand-picked · 1',
        'Tier B · 1',
      ]),
    )
    expect(screen.getByText('Not in this auction')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save plan' })).not.toBeInTheDocument()
  })
})
