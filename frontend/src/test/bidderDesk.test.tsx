import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LiveState } from '../api/realtime'
import { ifYouWin, maxBid, positionOf, squadByPosition } from '../pages/bidder/desk/plan'
import { FakeWebSocket, latestSocket, liveState, player, sync, team } from './fakeSocket'
import { renderApp } from './renderApp'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('bidder PC helpers', () => {
  it('maps categories to positions', () => {
    expect(positionOf('Goalkeeper')).toBe('GK')
    expect(positionOf('centre-back')).toBe('DEF')
    expect(positionOf('Striker')).toBe('FWD')
    expect(positionOf('Batter')).toBeNull()
  })

  it('works out the max bid and "if you win at X"', () => {
    expect(maxBid(1000, 2, 6, 50)).toBe(1000 - 3 * 50)
    const t = team({ points_left: 1580, players: [] })
    expect(ifYouWin(t, liveState({ min_players: 6, lowest_base_to_come: 50 }), 260)).toEqual({ pointsLeft: 1320, maxNext: 1320 - 4 * 50, stillNeeded: 5 })
  })

  it('groups the squad by position', () => {
    const squad = squadByPosition([
      { id: 1, name: 'Keeper', tier: 'B', category: 'Goalkeeper', points: 100, is_captain: false },
      { id: 2, name: 'Odd', tier: 'B', category: 'Coach', points: 50, is_captain: false },
    ])
    expect(squad.GK.map((p) => p.name)).toEqual(['Keeper'])
    expect(squad.bench.map((p) => p.name)).toEqual(['Odd'])
  })
})

describe('bidder PC screen', () => {
  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    localStorage.setItem('auction.token', 't')
  })
  afterEach(() => vi.unstubAllGlobals())

  async function open(state: LiveState) {
    const calls: { key: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const key = `${init?.method ?? 'GET'} ${url}`
        calls.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
        if (key === 'GET /api/v1/auth/me') return json({ id: 2, username: 'asha', display_name: 'Asha', roles: ['bidder'] })
        if (key === 'GET /api/v1/me/teams') return json([team()])
        if (key === 'PUT /api/v1/me/teams/11/formation') return json(team({ formation: '4-4-2' }))
        return json({ detail: `No mock for ${key}` }, 500)
      }),
    )
    renderApp('/bidder/7')
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
    const ws = latestSocket()
    act(() => {
      ws.open()
      ws.receive(sync(state, { user_id: 2, roles: ['bidder'] }))
      ws.receive({ type: 'bid_eligibility', auction_id: 7, data: { team_id: 11, can_bid: true, reason: null, next_amount: 100, max_bid: 880, points_left: 880 } })
    })
    return { ws, calls }
  }

  const upcoming = { ...player, id: 30, name: 'Next Keeper', category: 'Goalkeeper', status: 'available' as const }
  const state = liveState({
    phase: 'bidding',
    player,
    next_amount: 100,
    upcoming: [upcoming],
    rivals: [{ team_id: 11, can_bid: true, max_bid: 880, reason: null }],
  })

  it('shows every panel and bids with the keyboard', async () => {
    const { ws } = await open(state)
    for (const name of ['League table', 'Budget planner', 'Squad on the pitch', 'Scout notes', 'Bidding war', 'Rivals', 'Live ticker', 'Chat', 'Bid dock', 'Coming up next']) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument()
    }
    expect(within(screen.getByRole('region', { name: 'Rivals' })).getByText('Can bid')).toBeInTheDocument()
    await userEvent.keyboard(' ')
    expect(ws.commands()[0]).toEqual({ type: 'bid', amount: 100, ref: expect.any(String) })
  })

  it('does not bid when typing in the chat', async () => {
    const { ws } = await open(state)
    await userEvent.type(screen.getByPlaceholderText(/message/i), 'b ')
    expect(ws.commands().filter((c) => c.type === 'bid')).toEqual([])
  })

  it('lets the team change its formation and star upcoming players', async () => {
    const { calls } = await open(state)
    await userEvent.selectOptions(screen.getByLabelText('Formation'), '4-4-2')
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/v1/me/teams/11/formation')?.body).toEqual({ formation: '4-4-2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add Next Keeper to your watchlist' }))
    expect(screen.getByRole('button', { name: 'Remove Next Keeper from your watchlist' })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('auction.watchlist.7')).toBe('[30]')
  })
})
