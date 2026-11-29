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
    { name: 'A', players: [p(1, 'Asha', 'A')] },
    { name: 'B', players: [p(2, 'Bala', 'B'), p(3, 'Chen', 'B')] },
    { name: '', players: [p(4, 'Dev', '')] },
  ],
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
})
