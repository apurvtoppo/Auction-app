import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PlayerEntry } from '../api/players'
import { FakeWebSocket, latestSocket, liveState, player, sync, team } from './fakeSocket'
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

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  localStorage.setItem('auction.token', 't')
})
afterEach(() => vi.unstubAllGlobals())

const heic = () => new File(['fake heic bytes'], 'IMG_0001.HEIC', { type: 'image/heic' })

describe('users page: edit and delete', () => {
  const fan = { id: 9, username: 'fan', display_name: 'Fan', roles: ['spectator'], email: null, has_pin: false }

  it('edits name, username and email', async () => {
    const calls = mockApi({
      'GET /api/v1/users': () => json([admin, fan]),
      'PATCH /api/v1/users/9': (b) => json({ ...fan, ...(b as object) }),
    })
    renderApp('/admin/users')
    const ue = userEvent.setup()
    await ue.click(await screen.findByRole('button', { name: 'Edit details of Fan' }))
    const form = screen.getByRole('form', { name: 'Edit Fan' })
    const username = within(form).getByLabelText('Username')
    await ue.clear(username)
    await ue.type(username, 'x')
    await ue.click(within(form).getByRole('button', { name: 'Save details' }))
    expect(within(form).getByText(/Username must be 3 to 50/)).toBeInTheDocument()
    await ue.type(username, 'fan.one')
    await ue.type(within(form).getByLabelText(/Email/), 'fan@example.com')
    await ue.click(within(form).getByRole('button', { name: 'Save details' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PATCH /api/v1/users/9')?.body).toEqual({ username: 'xfan.one', email: 'fan@example.com' }),
    )
    expect(await screen.findByText('Details saved.')).toBeInTheDocument()
  })

  it('deletes a profile after a confirm, never your own, and shows refusals', async () => {
    const calls = mockApi({
      'GET /api/v1/users': () => json([admin, fan, { ...fan, id: 10, username: 'cap', display_name: 'Cap' }]),
      'DELETE /api/v1/users/9': () => new Response(null, { status: 204 }),
      'DELETE /api/v1/users/10': () => json({ detail: 'Cap owns Lions. Give the team another owner first.' }, 422),
    })
    renderApp('/admin/users')
    const ue = userEvent.setup()
    await screen.findByRole('button', { name: 'Delete Fan' })
    expect(screen.queryByRole('button', { name: 'Delete Admin' })).not.toBeInTheDocument()

    await ue.click(screen.getByRole('button', { name: 'Delete Fan' }))
    expect(calls.some((c) => c.key === 'DELETE /api/v1/users/9')).toBe(false)
    await ue.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/v1/users/9')).toBe(true))

    const capRow = screen.getByRole('button', { name: 'Delete Cap' }).closest('li') as HTMLElement
    await ue.click(within(capRow).getByRole('button', { name: 'Delete Cap' }))
    await ue.click(within(capRow).getByRole('button', { name: 'Yes, delete' }))
    expect(await screen.findByText(/Cap owns Lions/)).toBeInTheDocument()
  })
})

describe('player photos', () => {
  const kiran: PlayerEntry = {
    id: 1,
    position: 1,
    name: 'Kiran',
    category: 'Forward',
    tier: 'A',
    base_points: 100,
    is_captain: false,
    photo_url: null,
    attributes: {},
    status: 'available',
    sold_team_id: null,
    sold_team_name: null,
    sold_points: null,
  }

  it('uploads any picture format (HEIC here) from the edit form and shows it in the list', async () => {
    let photo: string | null = null
    const calls = mockApi({
      'GET /api/v1/auctions': () => json([{ id: 7, name: 'Cup', status: 'draft', tier_limits: {} }]),
      'GET /api/v1/lobby/auctions/7/players': () =>
        json({ auction: { id: 7, name: 'Cup', status: 'draft' }, players: [{ ...kiran, photo_url: photo }] }),
      'PUT /api/v1/auctions/7/players/1/photo': () => {
        photo = '/api/v1/images/5'
        return json({ ...kiran, photo_url: photo })
      },
    })
    renderApp('/admin/players/7')
    const ue = userEvent.setup({ applyAccept: false })
    await ue.click(await screen.findByRole('button', { name: 'Edit Kiran' }))
    const form = screen.getByRole('form', { name: 'Edit Kiran' })
    await ue.upload(within(form).getByLabelText('Add photo'), heic())
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/v1/auctions/7/players/1/photo')).toBe(true))
    const sent = calls.find((c) => c.key === 'PUT /api/v1/auctions/7/players/1/photo')?.body as FormData
    expect((sent.get('file') as File).name).toBe('IMG_0001.HEIC')
    expect(await within(form).findByRole('img', { name: 'Current photo' })).toHaveAttribute('src', '/api/v1/images/5')
    expect(within(form).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })

  it('shows the photo next to the player on stage for spectators', async () => {
    mockApi({ 'GET /api/v1/lobby/auctions': () => json([{ id: 7, name: 'Cup', status: 'live' }]) }, {
      id: 4,
      username: 'watch',
      display_name: 'Watcher',
      roles: ['spectator'],
    })
    renderApp('/spectator/7')
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
    const withPhoto = { ...player, photo_url: '/api/v1/images/8' }
    act(() => {
      latestSocket().open()
      latestSocket().receive(sync(liveState({ phase: 'bidding', player: withPhoto }), { user_id: 4, roles: ['spectator'] }))
    })
    expect(screen.getByRole('img', { name: 'Photo of Virat Example' })).toHaveAttribute('src', '/api/v1/images/8')
  })
})

describe('team logos', () => {
  it('lets the bidder upload a logo for their own team', async () => {
    const bidder = { id: 2, username: 'asha', display_name: 'Asha', roles: ['bidder'] }
    const calls = mockApi(
      {
        'GET /api/v1/lobby/auctions': () => json([{ id: 7, name: 'Cup', status: 'live' }]),
        'GET /api/v1/me/teams': () => json([team()]),
        'PUT /api/v1/me/teams/11/logo': () => json({ ...team(), logo_url: '/api/v1/images/3' }),
      },
      bidder,
    )
    renderApp('/bidder/7')
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0))
    act(() => {
      latestSocket().open()
      latestSocket().receive(sync(liveState(), { user_id: 2, roles: ['bidder'] }))
    })
    const ue = userEvent.setup({ applyAccept: false })
    await ue.click(screen.getByRole('button', { name: 'Rename or change logo' }))
    await ue.upload(screen.getByLabelText('Add logo'), new File(['<svg/>'], 'logo.gif', { type: 'image/gif' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/v1/me/teams/11/logo')).toBe(true))

    // the server's broadcast brings the new logo to every screen
    act(() => latestSocket().receive(sync(liveState({ teams: [team({ logo_url: '/api/v1/images/3' })] }), { user_id: 2, roles: ['bidder'] })))
    expect(document.querySelector('img[src="/api/v1/images/3"]')).not.toBeNull()
  })

  it('refuses files over 50 MB before uploading', async () => {
    const calls = mockApi({
      'GET /api/v1/appearance': () => json({ background: null }),
      'GET /api/v1/appearance/backgrounds': () => json({ active_key: 'none', max_upload_mb: 50, choices: [] }),
    })
    renderApp('/admin/background')
    const ue = userEvent.setup({ applyAccept: false })
    const big = new File(['x'], 'huge.tiff', { type: 'image/tiff' })
    Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 })
    await ue.upload(await screen.findByLabelText('Picture'), big)
    expect(screen.getByText(/over 50 MB/)).toBeInTheDocument()
    await ue.upload(screen.getByLabelText('Picture'), heic())
    expect(screen.queryByText(/over 50 MB/)).not.toBeInTheDocument()
    await ue.click(screen.getByRole('button', { name: 'Upload and use' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/v1/appearance/backgrounds')).toBe(true))
  })
})
