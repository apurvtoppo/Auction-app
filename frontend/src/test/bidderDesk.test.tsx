import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LiveState } from '../api/realtime'
import { formationShape, ifYouWin, maxBid, pitchPlan, positionOf, squadByPosition } from '../pages/bidder/desk/plan'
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

describe('squad pitch follows the squad size', () => {
  const sevenASide = { formation: '2-3-1', formation_options: ['2-3-1', '3-2-1', '2-2-2', '3-1-2'], side_size: 7, substitutes: 3 }

  it('reads formation shapes for any side size', () => {
    expect(formationShape('2-3-1')).toEqual({ GK: 1, DEF: 2, MID: 3, FWD: 1 })
    expect(formationShape('4-2-3-1')).toEqual({ GK: 1, DEF: 4, MID: 5, FWD: 1 })
    expect(formationShape('2-2')).toEqual({ GK: 1, DEF: 2, MID: 0, FWD: 2 })
  })

  it('puts extra players and players with no position on the bench', () => {
    const fwd = (id: number) => ({ id, name: `Striker ${id}`, tier: 'B', category: 'Forward', points: 100, is_captain: false })
    const plan = pitchPlan(team({ ...sevenASide, players: [fwd(1), fwd(2), { ...fwd(3), category: 'Coach' }] }))
    expect(plan.onPitch.FWD.map((p) => p.id)).toEqual([1])
    expect(plan.bench.map((p) => p.id)).toEqual([2, 3])
    expect(plan.benchSlots).toBe(3)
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
        if (key === 'GET /api/v1/me/teams') return json([team(sevenASide)])
        if (key === 'PUT /api/v1/me/teams/11/formation') return json(team({ ...sevenASide, formation: '3-2-1' }))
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

  const sevenASide = { formation: '2-3-1', formation_options: ['2-3-1', '3-2-1', '2-2-2', '3-1-2'], side_size: 7, substitutes: 3 }
  const upcoming = { ...player, id: 30, name: 'Next Keeper', category: 'Goalkeeper', status: 'available' as const }
  const state = liveState({
    phase: 'bidding',
    player,
    next_amount: 100,
    upcoming: [upcoming],
    rivals: [{ team_id: 11, can_bid: true, max_bid: 880, reason: null }],
    teams: [team(sevenASide), team({ ...sevenASide, id: 12, name: 'Tigers', owner_user_id: 3, formation: '3-2-1', players: [] })],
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

  it("shows a rival's squad, view only", async () => {
    await open(state)
    await userEvent.click(screen.getByRole('tab', { name: 'Tigers' }))
    const rival = screen.getByRole('region', { name: 'Tigers squad' })
    expect(within(rival).getByText('Formation 3-2-1')).toBeInTheDocument()
    expect(within(rival).queryByRole('combobox', { name: 'Formation' })).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: 'Mine' }))
    expect(screen.getByRole('combobox', { name: 'Formation' })).toBeInTheDocument()
  })

  it('does not bid when typing in the chat', async () => {
    const { ws } = await open(state)
    await userEvent.type(screen.getByPlaceholderText(/message/i), 'b ')
    expect(ws.commands().filter((c) => c.type === 'bid')).toEqual([])
  })

  it('lets the team change its formation and star upcoming players', async () => {
    const { calls } = await open(state)
    expect(screen.getByText(/7 a side \+ 3 substitutes/)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Substitutes' })).toBeInTheDocument()
    expect(within(screen.getByLabelText('Formation')).getAllByRole('option').map((o) => o.textContent)).toEqual(['2-3-1', '3-2-1', '2-2-2', '3-1-2'])
    await userEvent.selectOptions(screen.getByLabelText('Formation'), '3-2-1')
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/v1/me/teams/11/formation')?.body).toEqual({ formation: '3-2-1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add Next Keeper to your watchlist' }))
    expect(screen.getByRole('button', { name: 'Remove Next Keeper from your watchlist' })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('auction.watchlist.7')).toBe('[30]')
  })
})
