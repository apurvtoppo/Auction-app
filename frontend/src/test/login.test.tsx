import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Role } from '../api/types'
import { homePathFor } from '../roles'
import { renderApp } from './renderApp'

function mockLogin(roles: Role[]) {
  const user = { id: 1, username: 'priya', display_name: 'Priya', roles }
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/auth/login')) {
      return new Response(JSON.stringify({ access_token: 't', token_type: 'bearer', user }), { status: 200 })
    }
    return new Response(JSON.stringify(user), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function logIn() {
  const ue = userEvent.setup()
  await ue.type(screen.getByLabelText('Username or email'), 'priya')
  await ue.type(screen.getByLabelText('PIN'), '1234')
  await ue.click(screen.getByRole('button', { name: 'Log in' }))
}

afterEach(() => vi.unstubAllGlobals())

describe('homePathFor', () => {
  it('sends single-role users to their view and multi-role users to the picker', () => {
    expect(homePathFor(['bidder'])).toBe('/bidder')
    expect(homePathFor(['admin', 'auctioneer'])).toBe('/choose')
  })
})

describe('login page', () => {
  it('redirects to login when logged out', () => {
    renderApp('/admin')
    expect(screen.getByRole('heading', { name: 'Cognizant Football League Auction' })).toBeInTheDocument()
  })

  it('allows an empty PIN (spectators) but not a half-typed one, and strips non-digits', async () => {
    renderApp('/login')
    const ue = userEvent.setup()
    const submit = () => screen.getByRole('button', { name: 'Log in' })
    expect(submit()).toBeDisabled()
    await ue.type(screen.getByLabelText('Username or email'), 'priya')
    expect(submit()).toBeEnabled()
    await ue.type(screen.getByLabelText('PIN'), '1a2b3')
    expect(screen.getByLabelText('PIN')).toHaveValue('123')
    expect(submit()).toBeDisabled()
    await ue.type(screen.getByLabelText('PIN'), '4')
    expect(submit()).toBeEnabled()
  })

  it('sends a bidder to the bidder view', async () => {
    mockLogin(['bidder'])
    renderApp('/login')
    await logIn()
    expect(await screen.findByRole('heading', { name: 'My team' })).toBeInTheDocument()
    expect(localStorage.getItem('auction.token')).toBe('t')
  })

  it('asks a user with two roles which view to open', async () => {
    mockLogin(['admin', 'bidder'])
    renderApp('/login')
    await logIn()
    expect(await screen.findByText(/which view/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Admin/ })).toHaveAttribute('href', '/admin')
    expect(screen.getByRole('link', { name: /Bidder/ })).toHaveAttribute('href', '/bidder')
    expect(screen.queryByRole('link', { name: /Auctioneer/ })).not.toBeInTheDocument()
  })

  it('shows the server error on a wrong PIN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ detail: 'Incorrect username or PIN.' }), { status: 401 })),
    )
    renderApp('/login')
    await logIn()
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect username or PIN.')
  })

  it('sends a spectator away from the admin page', async () => {
    mockLogin(['spectator'])
    localStorage.setItem('auction.token', 't')
    renderApp('/admin')
    expect(await screen.findByRole('heading', { name: 'Live auction' })).toBeInTheDocument()
  })
})
