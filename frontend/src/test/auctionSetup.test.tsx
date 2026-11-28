import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuctionRules, AuctionSetup } from '../api/setup'
import { buildRulesUpdate, draftFrom } from '../pages/admin/auctions/rulesForm'
import { renderApp } from './renderApp'

const admin = { id: 1, username: 'admin', display_name: 'Admin', roles: ['admin'] }
const bidder = { id: 2, username: 'asha', display_name: 'Asha', roles: ['bidder'] }

const rules: AuctionRules = {
  id: 7,
  name: 'Office Cup',
  status: 'draft',
  theme: 'classic',
  starting_points: 1000,
  increment: 10,
  timer_enabled: false,
  timer_seconds: 30,
  late_bid_reset_seconds: null,
  min_players: 2,
  max_players: 8,
  tier_limits: { A: 2 },
}

const setup: AuctionSetup = {
  auction: rules,
  teams: [
    {
      id: 11,
      auction_id: 7,
      name: '<b>Lions</b>',
      colour: '#dc2626',
      logo: '🦁',
      points_budget: 1000,
      points_left: 1000,
      owner_user_id: null,
      owner_name: null,
      players: [{ id: 5, name: 'Cap One', tier: 'A', points: 0, is_captain: true }],
    },
  ],
  player_count: 12,
  captain_count: 2,
  unassigned_captains: [{ id: 6, name: 'Cap Two', tier: 'A', base_points: 50, is_captain: true }],
  tiers_in_use: { A: 12 },
  checks: [
    { level: 'error', message: 'Add at least 2 teams.' },
    { level: 'warning', message: '<b>Lions</b> has no bidder.' },
  ],
  ready: false,
}

type Handler = (body: unknown) => Response
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function mockApi(overrides: Record<string, Handler> = {}, me: unknown = admin) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, Handler> = {
    'GET /api/v1/auth/me': () => json(me),
    'GET /api/v1/auctions/7/setup': () => json(setup),
    'GET /api/v1/users': () => json([admin, bidder]),
    ...overrides,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ key, body })
      const handler = routes[key]
      return handler ? handler(body) : json({ detail: `No mock for ${key}` }, 500)
    }),
  )
  return calls
}

beforeEach(() => localStorage.setItem('auction.token', 't'))
afterEach(() => vi.unstubAllGlobals())

describe('auction setup page', () => {
  it('shows readiness, teams and captains, escaping names', async () => {
    mockApi()
    renderApp('/admin/auctions/7')
    expect(await screen.findByRole('heading', { name: /Office Cup/ })).toBeInTheDocument()
    const readiness = screen.getByRole('region', { name: 'Readiness' })
    expect(within(readiness).getByText('Add at least 2 teams.')).toBeInTheDocument()
    expect(within(readiness).getByText('<b>Lions</b> has no bidder.')).toBeInTheDocument()
    const teams = screen.getByRole('region', { name: 'Teams' })
    expect(within(teams).getByRole('heading', { name: '<b>Lions</b>' })).toBeInTheDocument()
    expect(within(teams).getByText('Cap One')).toBeInTheDocument()
    expect(document.querySelector('b')).toBeNull()
    expect(screen.getByRole('region', { name: 'Captains' })).toHaveTextContent('Cap Two')
  })

  it('saves only the changed rules', async () => {
    const calls = mockApi({ 'PATCH /api/v1/auctions/7': (b) => json({ ...rules, ...(b as object) }) })
    renderApp('/admin/auctions/7')
    const ue = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Auction rules' })
    const increment = within(form).getByLabelText('Bid increment (points)')
    await ue.clear(increment)
    await ue.type(increment, '25')
    await ue.click(within(form).getByRole('switch', { name: 'Use a timer for each player' }))
    await ue.click(within(form).getByRole('button', { name: 'Save rules' }))
    await screen.findByText('Saved')
    expect(calls.find((c) => c.key === 'PATCH /api/v1/auctions/7')?.body).toEqual({ increment: 25, timer_enabled: true })
  })

  it('shows the server error when a rule is rejected', async () => {
    mockApi({ 'PATCH /api/v1/auctions/7': () => json({ detail: 'Minimum players (9) can\'t be more than the maximum (8).' }, 400) })
    renderApp('/admin/auctions/7')
    const ue = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Auction rules' })
    const min = within(form).getByLabelText('Min players per team')
    await ue.clear(min)
    await ue.type(min, '9')
    await ue.click(within(form).getByRole('button', { name: 'Save rules' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("can't be more than the maximum")
  })

  it('adds a team with an owner and assigns a captain', async () => {
    const calls = mockApi({
      'POST /api/v1/auctions/7/teams': () => json(setup.teams[0], 201),
      'PUT /api/v1/auctions/7/players/6/team': () => json({}),
    })
    renderApp('/admin/auctions/7')
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('button', { name: '+ Add team' }))
    const form = screen.getByRole('form', { name: 'New team' })
    await ue.type(within(form).getByLabelText('Team name'), 'Tigers')
    await ue.selectOptions(within(form).getByLabelText('Bidder (owner)'), '2')
    await ue.click(within(form).getByRole('button', { name: 'Add team' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/v1/auctions/7/teams')).toBe(true))
    expect(calls.find((c) => c.key === 'POST /api/v1/auctions/7/teams')?.body).toMatchObject({
      name: 'Tigers',
      owner_user_id: 2,
      points_budget: 1000,
    })

    await ue.selectOptions(screen.getByLabelText('Team for Cap Two'), '11')
    await ue.click(screen.getByRole('button', { name: 'Assign' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PUT /api/v1/auctions/7/players/6/team')?.body).toEqual({ team_id: 11 }),
    )
  })
})

describe('rules form', () => {
  it('turns the late-bid reset off with null and checks numbers', () => {
    const d = draftFrom({ ...rules, late_bid_reset_seconds: 5 })
    expect(buildRulesUpdate(rules, d)).toEqual({ late_bid_reset_seconds: 5 })
    expect(buildRulesUpdate({ ...rules, late_bid_reset_seconds: 5 }, { ...d, lateReset: false })).toEqual({
      late_bid_reset_seconds: null,
    })
    expect(buildRulesUpdate(rules, { ...d, increment: '1.5' })).toMatch(/whole number/)
    expect(buildRulesUpdate(rules, { ...d, tiers: [{ key: 1, name: ' ', limit: '1' }] })).toBe('Every tier needs a name.')
  })
})

describe('users and roles', () => {
  it('creates a user and blocks Auctioneer with Bidder', async () => {
    const calls = mockApi({
      'POST /api/v1/users': (b) => json({ id: 3, ...(b as object) }, 201),
    })
    renderApp('/admin/users')
    const ue = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'New user' })
    // Bidder is preselected, so Auctioneer is disabled.
    expect(within(form).getByLabelText(/Auctioneer/)).toBeDisabled()
    await ue.type(within(form).getByLabelText('Username'), 'ravi')
    await ue.type(within(form).getByLabelText('Display name'), 'Ravi')
    await ue.type(within(form).getByLabelText(/PIN/), '12ab34')
    await ue.click(within(form).getByLabelText(/Spectator/))
    await ue.click(within(form).getByRole('button', { name: 'Add user' }))
    await screen.findByText('Ravi can now log in as ravi.')
    expect(calls.find((c) => c.key === 'POST /api/v1/users')?.body).toEqual({
      username: 'ravi',
      display_name: 'Ravi',
      pin: '1234',
      roles: ['bidder', 'spectator'],
    })
  })
})

describe('bidder team', () => {
  it('renames their own team', async () => {
    const team = { ...setup.teams[0], name: 'Lions', owner_user_id: 2, owner_name: 'Asha' }
    const calls = mockApi(
      {
        'GET /api/v1/me/teams': () => json([team]),
        'PATCH /api/v1/me/teams/11': (b) => json({ ...team, ...(b as object) }),
      },
      bidder,
    )
    renderApp('/bidder')
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('button', { name: 'Rename team' }))
    const input = screen.getByLabelText('Team name')
    await ue.clear(input)
    await ue.type(input, 'Roar FC')
    await ue.click(screen.getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /api/v1/me/teams/11')?.body).toEqual({ name: 'Roar FC' }))
  })
})
