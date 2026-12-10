import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LiveState } from '../api/realtime'
import { stageControls } from '../components/live/controls'
import { FakeWebSocket, latestSocket, liveState, player, sync, team } from './fakeSocket'
import { renderApp } from './renderApp'

const users = {
  auctioneer: { id: 1, username: 'host', display_name: 'Host', roles: ['auctioneer'] },
  bidder: { id: 2, username: 'asha', display_name: 'Asha', roles: ['bidder'] },
  spectator: { id: 4, username: 'watch', display_name: 'Watcher', roles: ['spectator'] },
  admin: { id: 5, username: 'admin', display_name: 'Admin', roles: ['admin'] },
}
type Who = keyof typeof users

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function mockApi(who: Who, extra: Record<string, (body: unknown) => Response> = {}) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, (body: unknown) => Response> = {
    'GET /api/v1/auth/me': () => json(users[who]),
    'GET /api/v1/lobby/auctions': () => json([{ id: 7, name: 'Office Cup', status: 'live' }]),
    'GET /api/v1/me/teams': () => json([team()]),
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

/** Render a role's route and feed it a state_sync. */
async function open(who: Who, path: string, state: LiveState) {
  mockApi(who)
  renderApp(path)
  await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
  const ws = latestSocket()
  act(() => {
    ws.open()
    ws.receive(sync(state, { user_id: users[who].id, roles: users[who].roles }))
  })
  return ws
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  localStorage.setItem('auction.token', 't')
})
afterEach(() => vi.unstubAllGlobals())

describe('stage controls', () => {
  const bid = { id: 1, team_id: 11, team_name: 'Lions', amount: 100, created_at: '2026-11-28T10:00:00Z' }

  it('has no Going button: the clock calls Going', () => {
    const actions = stageControls(liveState({ phase: 'bidding', player, bids: [bid] })).map((c) => c.label)
    expect(actions).toEqual(['Start bid', 'Sell player', 'Unsold', 'Undo bid'])
  })

  it('allows Sell player at any time once someone has bid', () => {
    const sell = (s: Partial<LiveState>) => stageControls(liveState({ player, ...s })).find((c) => c.action === 'sell')
    expect(sell({ phase: 'showing' })).toMatchObject({ enabled: false, hint: 'Start bid first' })
    expect(sell({ phase: 'bidding' })).toMatchObject({ enabled: false, hint: 'No bids yet' })
    expect(sell({ phase: 'bidding', bids: [bid] })?.enabled).toBe(true)
    expect(sell({ phase: 'closed', bids: [bid], sold_pending: true })?.enabled).toBe(true)
  })

  it('allows Unsold at any time while a player is on stage, even with bids', () => {
    const unsold = (s: Partial<LiveState>) => stageControls(liveState({ ...s })).find((c) => c.action === 'mark_unsold')
    expect(unsold({ phase: 'idle' })?.enabled).toBe(false)
    expect(unsold({ phase: 'showing', player })?.enabled).toBe(true)
    expect(unsold({ phase: 'bidding', player, bids: [bid] })?.enabled).toBe(true)
  })

  it('blocks everything while paused', () => {
    const controls = stageControls(liveState({ status: 'paused', phase: 'bidding', player, bids: [bid] }))
    expect(controls.every((c) => !c.enabled)).toBe(true)
    expect(controls.every((c) => c.hint === 'Paused: press Resume')).toBe(true)
  })
})

describe('auctioneer stage', () => {
  it('shows the player details before Start bid, and sends Start bid', async () => {
    const ws = await open('auctioneer', '/auctioneer/7', liveState({ phase: 'showing', player, next_amount: 100 }))
    const stage = screen.getByRole('region', { name: 'Player on stage' })
    expect(within(stage).getByRole('heading', { name: 'Rafa Example' })).toBeInTheDocument()
    expect(within(stage).getByText('Tier A')).toBeInTheDocument()
    expect(within(stage).getByText('Blue')).toBeInTheDocument()
    expect(within(stage).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByRole('button', { name: /^Sell player/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Going/ })).toBeNull()

    // Every detail opens in a pop-up, with the extra columns as plain text.
    await userEvent.click(within(stage).getByRole('button', { name: 'View full details' }))
    const dialog = screen.getByRole('dialog', { name: 'Rafa Example' })
    expect(within(dialog).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Start bid' }))
    expect(ws.commands()[0]).toMatchObject({ type: 'action', action: 'start_bid' })
  })

  it('lets the auctioneer pick an unsold player in the unsold round', async () => {
    const unsold = { ...player, id: 20, name: 'Comeback Kid', status: 'unsold' as const }
    const ws = await open('auctioneer', '/auctioneer/7', liveState({ round: 'unsold', players_left: 0, unsold_pool: [unsold] }))
    await userEvent.click(screen.getByRole('button', { name: /Comeback Kid/ }))
    expect(ws.commands()[0]).toMatchObject({ action: 'show_player', player_id: 20 })
  })

  it('shows the server reason when an action is refused', async () => {
    const ws = await open('auctioneer', '/auctioneer/7', liveState())
    await userEvent.click(screen.getByRole('button', { name: 'Show next player' }))
    act(() => ws.reply('Finish the player on stage first.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish the player on stage first.')
  })

  it('has increment and timer controls', async () => {
    await open('auctioneer', '/auctioneer/7', liveState())
    const form = screen.getByRole('form', { name: 'Increment and timer' })
    expect(within(form).getByLabelText('Increment')).toHaveValue(10)
    expect(within(form).getByLabelText('Seconds per player')).toHaveValue(60)
  })
})

describe('bidder screen', () => {
  const biddingState = liveState({ phase: 'bidding', player, next_amount: 100 })

  it('disables the Bid button with the reason when the team cannot bid', async () => {
    const ws = await open('bidder', '/bidder/7', biddingState)
    act(() =>
      ws.receive({
        type: 'bid_eligibility',
        auction_id: 7,
        data: { team_id: 11, can_bid: false, reason: 'Not enough points: you can bid at most 80.', next_amount: 100, max_bid: 80, points_left: 880 },
      }),
    )
    expect(screen.getByRole('button', { name: /Bid 100/ })).toBeDisabled()
    expect(screen.getByText('Not enough points: you can bid at most 80.')).toBeInTheDocument()
  })

  it('bids the amount on the button', async () => {
    const ws = await open('bidder', '/bidder/7', biddingState)
    act(() =>
      ws.receive({
        type: 'bid_eligibility',
        auction_id: 7,
        data: { team_id: 11, can_bid: true, reason: null, next_amount: 100, max_bid: 880, points_left: 880 },
      }),
    )
    await userEvent.click(screen.getByRole('button', { name: /Bid 100/ }))
    expect(ws.commands()[0]).toEqual({ type: 'bid', amount: 100, ref: expect.any(String) })
  })

  it('says "You were outbid" when another team takes the lead', async () => {
    const bid = (team_id: number, team_name: string, amount: number, id: number) => ({ id, team_id, team_name, amount, created_at: '2026-11-28T10:00:00Z' })
    const mine = bid(11, 'Lions', 100, 1)
    const ws = await open('bidder', '/bidder/7', { ...biddingState, high_bid: mine, bids: [mine] })
    const theirs = bid(12, 'Tigers', 110, 2)
    act(() => ws.receive({ type: 'bid_placed', auction_id: 7, state: { ...biddingState, high_bid: theirs, bids: [theirs, mine] } }))
    expect(screen.getByText('You were outbid')).toBeInTheDocument()
  })

  it('shows own squad with the price paid, and renames the team', async () => {
    const calls = mockApi('bidder', { 'PATCH /api/v1/me/teams/11': (b) => json({ ...team(), ...(b as object) }) })
    renderApp('/bidder/7')
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
    act(() => {
      latestSocket().open()
      latestSocket().receive(sync(biddingState, { user_id: 2, roles: ['bidder'] }))
    })
    const squad = screen.getByRole('region', { name: 'Your squad' })
    expect(within(squad).getByText('Bought Bo')).toBeInTheDocument()
    expect(within(squad).getByText('120')).toBeInTheDocument()
    expect(within(squad).getByText('A: 1/1')).toBeInTheDocument()

    const ue = userEvent.setup()
    await ue.click(screen.getByRole('button', { name: 'Rename or change logo' }))
    const input = screen.getByLabelText('Team name')
    await ue.clear(input)
    await ue.type(input, 'Roar FC')
    await ue.click(screen.getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /api/v1/me/teams/11')?.body).toEqual({ name: 'Roar FC' }))
  })

  it('opens the only auction straight from /bidder', async () => {
    mockApi('bidder')
    renderApp('/bidder')
    await waitFor(() => expect(latestSocket()?.url).toContain('/api/v1/auctions/7/ws'))
  })
})

describe('spectator display', () => {
  it('is view only but can chat', async () => {
    const ws = await open('spectator', '/spectator/7', liveState({ phase: 'bidding', player }))
    expect(screen.getByRole('heading', { name: 'Rafa Example' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Bid|Start bid|Going|Sell/ })).toBeNull()
    await userEvent.type(screen.getByLabelText('Message'), 'Go Lions!')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(ws.commands()[0]).toMatchObject({ type: 'chat_send', text: 'Go Lions!' })
  })

  it('shows every team with points left and prices paid', async () => {
    await open('spectator', '/spectator/7', liveState())
    const board = screen.getByRole('region', { name: 'Leaderboard: points left' })
    expect(within(board).getByText('880')).toBeInTheDocument()
    const lions = within(board).getByRole('list', { name: 'Lions squad' })
    expect(lions).toHaveTextContent('Bought Bo · B · 120')
    expect(lions).toHaveTextContent('Cap One · A · captain')
  })

  it('opens every team squad pitch and the player pool', async () => {
    await open('spectator', '/spectator/7', liveState())
    expect(screen.getByRole('button', { name: 'Players' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Squads' }))
    const dialog = screen.getByRole('dialog', { name: 'Squads' })
    expect(within(dialog).getByRole('region', { name: 'Lions squad' })).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: 'Tigers squad' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: 'Formation' })).toBeNull() // view only
  })

  it('shows SOLD after the sale', async () => {
    const ws = await open('spectator', '/spectator/7', liveState({ phase: 'closed', player, sold_pending: true }))
    const sold = liveState({
      teams: [team({ players: [...team().players, { id: 9, name: 'Rafa Example', tier: 'A', points: 150, is_captain: false }] })],
    })
    act(() => ws.receive({ type: 'lot_sold', auction_id: 7, state: sold }))
    expect(screen.getByText('Sold!')).toBeInTheDocument()
    expect(screen.getByText('Rafa Example to Lions for 150')).toBeInTheDocument()
  })
})

describe('admin live monitor', () => {
  it('lists the controls and every team with prices', async () => {
    const ws = await open('admin', '/admin/live/7', liveState())
    const table = screen.getByRole('region', { name: 'Teams' })
    expect(within(table).getByText(/Bought Bo \(120\)/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show next player' }))
    expect(ws.commands()[0]).toMatchObject({ action: 'show_player' })
  })
})
