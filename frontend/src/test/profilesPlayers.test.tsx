import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PlayerEntry, PlayerList } from '../api/players'
import { renderApp } from './renderApp'

type Handler = (body: unknown) => Response
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const admin = { id: 1, username: 'admin', display_name: 'Admin', roles: ['admin'], has_pin: true }

function mockApi(routes: Record<string, Handler>, me: unknown = admin) {
  const calls: { key: string; body: unknown }[] = []
  const all: Record<string, Handler> = { 'GET /api/v1/auth/me': () => json(me), ...routes }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
      calls.push({ key, body })
      const handler = all[key]
      return handler ? handler(body) : json({ detail: `No mock for ${key}` }, 404)
    }),
  )
  return calls
}

afterEach(() => vi.unstubAllGlobals())

const player = (over: Partial<PlayerEntry>): PlayerEntry => ({
  id: 1,
  position: 1,
  name: 'Kiran',
  category: 'Forward',
  tier: 'A',
  base_points: 100,
  is_captain: false,
  attributes: {},
  status: 'available',
  sold_team_id: null,
  sold_team_name: null,
  sold_points: null,
  ...over,
})

const list: PlayerList = {
  auction: { id: 7, name: 'Office Cup', status: 'draft' },
  players: [
    player({}),
    player({ id: 2, position: 2, name: '<img src=x>', status: 'sold', sold_team_id: 3, sold_team_name: 'Lions', sold_points: 140 }),
    player({ id: 3, position: 3, name: 'Cap', is_captain: true, status: 'sold', sold_team_name: 'Lions', sold_points: 0 }),
    player({ id: 4, position: 4, name: 'Mo', tier: 'B', status: 'unsold' }),
  ],
}

describe('create profile', () => {
  it('signs up a spectator with name and email, no PIN', async () => {
    const user = { id: 9, username: 'priya', display_name: 'Priya', roles: ['spectator'], has_pin: false }
    const calls = mockApi({
      'GET /api/v1/auth/config': () => json({ signup_enabled: true, google_client_id: null }),
      'POST /api/v1/auth/signup': () => json({ access_token: 't', token_type: 'bearer', user }, 201),
    })
    renderApp('/login')
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('tab', { name: 'Create profile' }))
    expect(screen.getByText('Join the application to view the auction')).toBeInTheDocument()
    const submit = screen.getByRole('button', { name: 'Create profile' })
    await ue.type(screen.getByLabelText('Email'), 'priya@example')
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()
    await ue.type(screen.getByLabelText('Email'), '.com')
    expect(submit).toBeDisabled() // the name is required
    await ue.type(screen.getByLabelText('Your name'), 'Priya')
    await ue.click(submit)
    expect(await screen.findByRole('heading', { name: 'Live auction' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Profile created successfully, contact admin for higher roles')
    await ue.click(screen.getByRole('button', { name: 'Close message' }))
    expect(screen.queryByText(/Profile created successfully/)).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/v1/auth/signup')?.body).toEqual({
      display_name: 'Priya',
      email: 'priya@example.com',
    })
    expect(screen.queryByLabelText('PIN')).not.toBeInTheDocument()
  })

  it('logs a spectator in by email without a PIN', async () => {
    const user = { id: 9, username: 'priya', display_name: 'Priya', roles: ['spectator'] }
    const calls = mockApi({
      'POST /api/v1/auth/login': () => json({ access_token: 't', token_type: 'bearer', user }),
    })
    renderApp('/login')
    const ue = userEvent.setup()
    await ue.type(screen.getByLabelText('Username or email'), 'priya@example.com')
    await ue.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByRole('heading', { name: 'Live auction' })
    expect(calls.find((c) => c.key === 'POST /api/v1/auth/login')?.body).toEqual({ username: 'priya@example.com', pin: null })
  })

  it('hides sign-up when the server switches it off', async () => {
    mockApi({ 'GET /api/v1/auth/config': () => json({ signup_enabled: false, google_client_id: null }) })
    renderApp('/login')
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Create profile' })).not.toBeInTheDocument())
    expect(screen.getByLabelText('Username or email')).toBeInTheDocument()
  })
})

describe('users page', () => {
  it('asks for a PIN when a spectator without one becomes a bidder', async () => {
    const priya = { id: 9, username: 'priya', display_name: 'Priya', roles: ['spectator'], email: 'p@x.com', has_pin: false, google_linked: true }
    const calls = mockApi({
      'GET /api/v1/users': () => json([admin, priya]),
      'PUT /api/v1/users/9/roles': (b) => json({ ...priya, roles: (b as { roles: string[] }).roles, has_pin: true }),
    })
    localStorage.setItem('auction.token', 't')
    renderApp('/admin/users')
    const ue = userEvent.setup()
    const row = (await screen.findByText('p@x.com')).closest('li') as HTMLElement
    expect(within(row).getByText('No PIN')).toBeInTheDocument()
    expect(within(row).getByText('Google')).toBeInTheDocument()
    await ue.click(within(row).getByLabelText(/Bidder/))
    const save = within(row).getByRole('button', { name: 'Save roles' })
    expect(save).toBeDisabled()
    await ue.type(within(row).getByLabelText('PIN for Priya'), '5151')
    await ue.click(save)
    await within(row).findByText('Roles saved.')
    expect(calls.find((c) => c.key === 'PUT /api/v1/users/9/roles')?.body).toEqual({ roles: ['bidder', 'spectator'], pin: '5151' })
  })

  it('creates a spectator by email with no PIN', async () => {
    const calls = mockApi({
      'GET /api/v1/users': () => json([admin]),
      'POST /api/v1/users': (b) => json({ id: 3, username: 'esha', ...(b as object) }, 201),
    })
    localStorage.setItem('auction.token', 't')
    renderApp('/admin/users')
    const ue = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'New user' })
    await ue.type(within(form).getByLabelText('Display name'), 'Esha')
    await ue.type(within(form).getByLabelText(/^Email/), 'esha@example.com')
    await ue.click(within(form).getByLabelText(/Bidder/)) // untick the preselected Bidder
    await ue.click(within(form).getByLabelText(/Spectator/))
    expect(within(form).getByLabelText(/PIN \(not needed/)).toBeDisabled()
    await ue.click(within(form).getByRole('button', { name: 'Add user' }))
    await screen.findByText(/Esha can now log in as esha@example.com/)
    expect(calls.find((c) => c.key === 'POST /api/v1/users')?.body).toEqual({
      email: 'esha@example.com',
      display_name: 'Esha',
      roles: ['spectator'],
    })
  })
})

describe('auctions list', () => {
  it('edits and deletes an auction after a confirm, but not a running one', async () => {
    const auctions = [
      { id: 7, name: 'Office Cup', status: 'draft', tier_limits: {} },
      { id: 8, name: 'Live Cup', status: 'live', tier_limits: {} },
    ]
    const calls = mockApi({
      'GET /api/v1/auctions': () => json(auctions),
      'DELETE /api/v1/auctions/7': () => new Response(null, { status: 204 }),
    })
    localStorage.setItem('auction.token', 't')
    renderApp('/admin/auctions')
    const ue = userEvent.setup()
    expect(await screen.findByRole('link', { name: 'Edit Office Cup' })).toHaveAttribute('href', '/admin/auctions/7')
    expect(screen.getByRole('button', { name: 'Delete Live Cup' })).toBeDisabled()
    await ue.click(screen.getByRole('button', { name: 'Delete Office Cup' }))
    expect(calls.some((c) => c.key === 'DELETE /api/v1/auctions/7')).toBe(false)
    const confirm = screen.getByRole('alertdialog', { name: 'Delete Office Cup?' })
    await ue.click(within(confirm).getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/v1/auctions/7')).toBe(true))
  })
})

describe('player list', () => {
  it('lets the admin filter and edit a player, escaping names', async () => {
    const calls = mockApi({
      'GET /api/v1/auctions': () => json([{ id: 7, name: 'Office Cup', status: 'draft', tier_limits: { A: 2, B: 3 } }]),
      'GET /api/v1/lobby/auctions/7/players': () => json(list),
      'PATCH /api/v1/auctions/7/players/1': () => json({}),
    })
    localStorage.setItem('auction.token', 't')
    renderApp('/admin/players/7')
    const ue = userEvent.setup()
    const table = await screen.findByRole('list', { name: 'Players' })
    expect(within(table).getByText('<img src=x>')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
    expect(within(table).getByText('Sold to Lions for 140')).toBeInTheDocument()
    expect(within(table).getByText('Captain of Lions')).toBeInTheDocument()

    await ue.click(screen.getByRole('button', { name: /^Unsold/ }))
    expect(within(table).queryByText('Kiran')).not.toBeInTheDocument()
    expect(within(table).getByText('Mo')).toBeInTheDocument()
    await ue.click(screen.getByRole('button', { name: /^All/ }))

    await ue.click(screen.getByRole('button', { name: 'Edit Kiran' }))
    const form = screen.getByRole('form', { name: 'Edit Kiran' })
    await ue.selectOptions(within(form).getByLabelText('Tier'), 'B')
    const base = within(form).getByLabelText('Base points')
    await ue.clear(base)
    await ue.type(base, '120')
    await ue.click(within(form).getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PATCH /api/v1/auctions/7/players/1')?.body).toEqual({ tier: 'B', base_points: 120 }),
    )
  })

  it('opens the read-only list from the bidder screen', async () => {
    const bidder = { id: 2, username: 'bina', display_name: 'Bina', roles: ['bidder'] }
    mockApi({ 'GET /api/v1/lobby/auctions/7/players': () => json(list) }, bidder)
    localStorage.setItem('auction.token', 't')
    renderApp('/bidder/7')
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('button', { name: 'Players' }))
    const drawer = await screen.findByRole('dialog', { name: 'Players' })
    expect(await within(drawer).findByText('Kiran')).toBeInTheDocument()
    expect(within(drawer).queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument()
    await ue.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Players' })).not.toBeInTheDocument()
  })
})

describe('background picture', () => {
  it('shows the admin choice behind screens and lets the admin switch it', async () => {
    const choices = {
      active_key: 'builtin:stadium-night',
      max_upload_mb: 50,
      choices: [
        { key: 'builtin:stadium-night', label: 'Stadium at night', url: '/backgrounds/stadium-night.svg', builtin: true },
        { key: 'upload:4', label: 'Our ground', url: '/api/v1/appearance/backgrounds/4/image', builtin: false },
      ],
    }
    const calls = mockApi({
      'GET /api/v1/appearance': () => json({ background: choices.choices[0] }),
      'GET /api/v1/appearance/backgrounds': () => json(choices),
      'PUT /api/v1/appearance/background': () => json({ background: choices.choices[1] }),
    })
    localStorage.setItem('auction.token', 't')
    renderApp('/admin/background')
    const ue = userEvent.setup()
    const backdrop = await screen.findByTestId('app-backdrop')
    expect(backdrop.style.backgroundImage).toContain('/backgrounds/stadium-night.svg')
    await ue.click(await screen.findByRole('button', { name: 'Use Our ground' }))
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /api/v1/appearance/background')?.body).toEqual({ key: 'upload:4' }))
    expect(screen.getByRole('button', { name: 'Delete Our ground' })).toBeInTheDocument()
  })
})
