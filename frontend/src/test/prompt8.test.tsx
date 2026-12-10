// Results page and export, Simulate bidders switch, themes on the live screens, sound mute.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LiveState } from '../api/realtime'
import type { AuctionResults } from '../api/results'
import { exportFileName } from '../api/results'
import { FakeWebSocket, latestSocket, liveState, sync } from './fakeSocket'
import { renderApp } from './renderApp'

const users = {
  admin: { id: 5, username: 'admin', display_name: 'Admin', roles: ['admin'] },
  spectator: { id: 4, username: 'watch', display_name: 'Watcher', roles: ['spectator'] },
  auctioneer: { id: 1, username: 'host', display_name: 'Host', roles: ['auctioneer'] },
}
type Who = keyof typeof users
type Route = (body: unknown) => Response

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function mockApi(who: Who, extra: Record<string, Route> = {}) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, Route> = {
    'GET /api/v1/auth/me': () => json(users[who]),
    ...extra,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ key, body })
      return routes[key]?.(body) ?? json({ detail: `No mock for ${key}` }, 500)
    }),
  )
  return calls
}

async function openLive(who: Who, path: string, state: LiveState, extra: Record<string, Route> = {}) {
  const calls = mockApi(who, extra)
  renderApp(path)
  await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
  const ws = latestSocket()
  act(() => {
    ws.open()
    ws.receive(sync(state, { user_id: users[who].id, roles: users[who].roles }))
  })
  return { ws, calls }
}

const player = (over: Partial<AuctionResults['teams'][number]['players'][number]> = {}) => ({
  id: 1,
  position: 1,
  name: 'Asha',
  category: 'Forward',
  tier: 'A',
  base_points: 100,
  outcome: 'sold' as const,
  team_id: 11,
  team_name: 'Lions',
  points: 340,
  ...over,
})

const results: AuctionResults = {
  auction_id: 7,
  name: 'Office Cup',
  status: 'completed',
  final: true,
  min_players: 2,
  max_players: 5,
  teams: [
    {
      id: 11,
      name: 'Lions',
      colour: '#2563eb',
      logo: '🦁',
      owner_name: 'Asha',
      points_budget: 1000,
      points_spent: 340,
      points_left: 660,
      players: [player({ id: 3, name: 'Cap', outcome: 'captain', points: 0, tier: 'B' }), player()],
      player_count: 2,
      tier_counts: { B: 1, A: 1 },
      below_minimum: false,
      players_short: 0,
    },
    {
      id: 12,
      name: 'Tigers',
      colour: '#dc2626',
      logo: '',
      owner_name: null,
      points_budget: 1000,
      points_spent: 0,
      points_left: 1000,
      players: [],
      player_count: 0,
      tier_counts: {},
      below_minimum: true,
      players_short: 2,
    },
  ],
  unsold: [player({ id: 2, name: '<b>Bala</b>', outcome: 'unsold', team_id: null, team_name: null, points: null })],
  not_auctioned: [],
  totals: { players: 3, sold: 1, captains: 1, unsold: 1, not_auctioned: 0, points_spent: 340, top_buy: player() },
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  localStorage.clear()
  localStorage.setItem('auction.token', 't')
})
afterEach(() => vi.unstubAllGlobals())

describe('results page', () => {
  it('shows each squad with the price paid, warnings and the unsold list', async () => {
    mockApi('admin', { 'GET /api/v1/auctions/7/results': () => json(results) })
    renderApp('/admin/results/7')
    const lions = await screen.findByRole('region', { name: 'Lions' })
    const rows = within(lions).getAllByRole('row').map((r) => r.textContent)
    expect(rows).toEqual(expect.arrayContaining(['CapForwardBCaptain · 0', 'AshaForwardA340']))
    expect(within(lions).getByText('660')).toBeInTheDocument()
    const tigers = screen.getByRole('region', { name: 'Tigers' })
    expect(within(tigers).getByRole('note')).toHaveTextContent('Below the minimum squad: 2 more players needed for 2.')
    const unsold = screen.getByRole('region', { name: 'Unsold' })
    expect(within(unsold).getByText('<b>Bala</b>')).toBeInTheDocument() // shown as text, never HTML
    expect(screen.getByText('Final results.')).toBeInTheDocument()
  })

  it('downloads the Excel and CSV exports', async () => {
    const calls = mockApi('admin', {
      'GET /api/v1/auctions/7/results': () => json(results),
      'GET /api/v1/auctions/7/results/export?format=xlsx': () => new Response('x'),
      'GET /api/v1/auctions/7/results/export?format=csv': () => new Response('x'),
    })
    const createUrl = vi.fn(() => 'blob:x')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderApp('/admin/results/7')
    await userEvent.click(await screen.findByRole('button', { name: /Excel/ }))
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByRole('button', { name: /CSV/ }))
    await waitFor(() => expect(click).toHaveBeenCalledTimes(2))
    expect(calls.map((c) => c.key)).toEqual(
      expect.arrayContaining([
        'GET /api/v1/auctions/7/results/export?format=xlsx',
        'GET /api/v1/auctions/7/results/export?format=csv',
      ]),
    )
    click.mockRestore()
  })

  it('names files like the server', () => {
    expect(exportFileName('Office Cup 2026!', 'csv')).toBe('office-cup-2026-results.csv')
    expect(exportFileName('★★', 'xlsx')).toBe('auction-results.xlsx')
  })
})

describe('simulate bidders', () => {
  it('lets the admin start and stop the bots', async () => {
    const { ws, calls } = await openLive('admin', '/admin/live/7', liveState(), {
      'PUT /api/v1/auctions/7/live/bots': (body) => json(liveState({ bots: { enabled: (body as { enabled: boolean }).enabled, team_ids: [12] } })),
    })
    const card = screen.getByRole('region', { name: 'Simulate bidders' })
    await userEvent.click(within(card).getByRole('switch', { name: 'Start bots' }))
    expect(calls.find((c) => c.key === 'PUT /api/v1/auctions/7/live/bots')?.body).toEqual({ enabled: true })
    act(() => ws.receive({ type: 'bots_changed', auction_id: 7, state: liveState({ bots: { enabled: true, team_ids: [12] } }) }))
    expect(within(card).getByRole('status')).toHaveTextContent('Bots are playing Tigers.')
    expect(within(card).getByRole('switch', { name: 'Stop bots' })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('themes and sounds', () => {
  it('follows the auction theme on the spectator screen, live', async () => {
    const { ws } = await openLive('spectator', '/spectator/7', liveState())
    const root = () => document.querySelector('[data-theme]') as HTMLElement
    expect(root().dataset.theme).toBe('classic')
    expect(root().style.getPropertyValue('--color-indigo-950')).toBe('')
    act(() => ws.receive({ type: 'settings_changed', auction_id: 7, state: liveState({ theme: 'retro' }) }))
    expect(root().dataset.theme).toBe('retro')
    expect(root().style.getPropertyValue('--color-indigo-950')).toMatch(/^oklch\(/)
    expect(root().style.getPropertyValue('--font-display')).toContain('VT323')
  })

  it('each device can mute, and the admin can turn sounds off', async () => {
    const { ws } = await openLive('auctioneer', '/auctioneer/7', liveState({ theme: 'quiz' }))
    expect((document.querySelector('[data-theme]') as HTMLElement).dataset.theme).toBe('quiz')
    const button = screen.getByRole('button', { name: /Sound on/ })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(button)
    expect(screen.getByRole('button', { name: /Sound off/ })).toHaveAttribute('aria-pressed', 'false')
    expect(localStorage.getItem('auction.sound.muted')).toBe('1')
    act(() => ws.receive({ type: 'settings_changed', auction_id: 7, state: liveState({ sounds_enabled: false }) }))
    expect(screen.getByRole('button', { name: /Sounds off for this auction/ })).toBeDisabled()
  })
})
