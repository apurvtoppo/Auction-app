import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ImportPreview, ValidationReport } from '../api/imports'
import { mappingProblem } from '../pages/admin/import/mapping'
import { renderApp } from './renderApp'

const admin = { id: 1, username: 'admin', display_name: 'Admin', roles: ['admin'] }
const auctions = [
  { id: 7, name: 'Office League', status: 'draft', tier_limits: { A: 2, B: 3 } },
  { id: 8, name: 'Live Cup', status: 'live', tier_limits: {} },
]

const preview: ImportPreview = {
  import_id: 'imp1',
  filename: 'players.csv',
  columns: ['Player', 'Price', 'Grade', 'Country'],
  total_rows: 3,
  preview: [
    { Player: 'Asha', Price: '100', Grade: 'A', Country: 'IN' },
    { Player: '<script>alert(1)</script>', Price: '50', Grade: 'B', Country: '' },
    { Player: 'asha', Price: '20', Grade: 'B', Country: 'UK' },
  ],
  suggested_mapping: { name: 'Player', base_points: 'Price', category: null, tier: 'Grade', captain: null },
}

const report: ValidationReport = {
  import_id: 'imp1',
  mode: 'append',
  total_rows: 3,
  valid_rows: 1,
  error_rows: 1,
  duplicate_rows: 1,
  warning_rows: 0,
  captains: 0,
  tiers_found: ['A'],
  issues: [
    { row: 3, name: '<script>alert(1)</script>', status: 'error', messages: ["Unknown tier 'Z'. Use one of: A, B."], duplicate_of: null },
    { row: 4, name: 'asha', status: 'duplicate', messages: ['Same name as row 2. Skipped unless you keep it.'], duplicate_of: 2 },
  ],
}

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function mockApi(overrides: Record<string, Handler> = {}) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, Handler> = {
    'GET /api/v1/auth/me': () => json(admin),
    'GET /api/v1/auctions': () => json(auctions),
    'POST /api/v1/auctions/7/imports': () => json(preview),
    'POST /api/v1/auctions/7/imports/imp1/validate': () => json(report),
    'POST /api/v1/auctions/7/imports/imp1/confirm': () =>
      json({ auction_id: 7, mode: 'append', imported: 2, skipped_errors: 1, skipped_duplicates: 0, total_players: 2 }),
    ...overrides,
  }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
    calls.push({ key, body })
    const handler = routes[key]
    return handler ? handler(init) : json({ detail: `No mock for ${key}` }, 500)
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

async function goToUpload() {
  renderApp('/admin/import')
  const ue = userEvent.setup()
  await screen.findByRole('heading', { name: 'Import players' })
  const select = await screen.findByLabelText('Auction')
  await waitFor(() => expect(within(select).getByRole('option', { name: /Office League/ })).toBeInTheDocument())
  await ue.selectOptions(select, '7')
  return ue
}

async function uploadCsv(ue: ReturnType<typeof userEvent.setup>) {
  const file = new File(['Player,Price\nAsha,100\n'], 'players.csv', { type: 'text/csv' })
  await ue.upload(screen.getByLabelText('Player file'), file)
  await ue.click(screen.getByRole('button', { name: 'Upload and preview' }))
}

beforeEach(() => localStorage.setItem('auction.token', 't'))
afterEach(() => vi.unstubAllGlobals())

describe('import wizard', () => {
  it('walks through upload, preview, mapping, review and done', async () => {
    const calls = mockApi()
    const ue = await goToUpload()
    expect(screen.getByText(/Tiers in this auction/)).toHaveTextContent('A, B')
    await uploadCsv(ue)

    // Preview: first rows shown as plain text, never as HTML.
    expect(await screen.findByRole('heading', { name: 'Does this look right?' })).toBeInTheDocument()
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
    expect(screen.getByText(/showing 3 of 3 rows/)).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Import progress' })).toHaveTextContent('Preview')
    await ue.click(screen.getByRole('button', { name: 'Next: map columns' }))

    // Mapping: the guess is pre-filled, unmapped columns default to extras.
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Player')
    expect(screen.getByLabelText(/^Base points/)).toHaveValue('Price')
    expect(screen.getByLabelText(/^Category/)).toHaveValue('')
    expect(screen.getByRole('checkbox', { name: 'Country' })).toBeChecked()
    await ue.click(screen.getByRole('button', { name: 'Check rows' }))

    // Review: row-level problems, duplicates can be kept.
    expect(await screen.findByRole('heading', { name: 'Check before importing' })).toBeInTheDocument()
    // The phone card list and the desktop table hold the same rows; check the table.
    const table = screen.getByRole('table')
    expect(within(table).getByText("Unknown tier 'Z'. Use one of: A, B.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Import 1 player' })).toBeEnabled()
    await ue.click(screen.getByRole('checkbox', { name: 'Keep row 4 anyway' }))
    await ue.click(screen.getByRole('button', { name: 'Errors (1)' }))
    expect(within(screen.getByRole('table')).queryByText('asha')).not.toBeInTheDocument()
    await ue.click(screen.getByRole('button', { name: 'Import 2 players' }))

    expect(await screen.findByRole('heading', { name: '2 players imported' })).toBeInTheDocument()
    expect(screen.getByText(/Office League now has/)).toBeInTheDocument()

    const validate = calls.find((c) => c.key.endsWith('/validate'))
    expect(validate?.body).toEqual({
      mapping: { name: 'Player', base_points: 'Price', category: null, tier: 'Grade', captain: null, extras: ['Country'] },
      mode: 'append',
    })
    const confirm = calls.find((c) => c.key.endsWith('/confirm'))
    expect(confirm?.body).toMatchObject({ mode: 'append', keep_duplicate_rows: [4] })
  })

  it('rejects the wrong file type before uploading', async () => {
    const calls = mockApi()
    const ue = userEvent.setup({ applyAccept: false })
    renderApp('/admin/import')
    const select = await screen.findByLabelText('Auction')
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3))
    await ue.selectOptions(select, '7')
    await ue.upload(screen.getByLabelText('Player file'), new File(['x'], 'players.pdf'))
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose an .xlsx or .csv file.')
    expect(screen.getByRole('button', { name: 'Upload and preview' })).toBeDisabled()
    expect(calls.some((c) => c.key.includes('/imports'))).toBe(false)
  })

  it('shows the server error when the upload fails', async () => {
    mockApi({ 'POST /api/v1/auctions/7/imports': () => json({ detail: 'This file is not a valid .xlsx workbook.' }, 415) })
    const ue = await goToUpload()
    await uploadCsv(ue)
    expect(await screen.findByRole('alert')).toHaveTextContent('This file is not a valid .xlsx workbook.')
    expect(screen.getByRole('heading', { name: 'Upload your player list' })).toBeInTheDocument()
  })

  it('disables Replace for an auction that is not a draft', async () => {
    mockApi({ 'POST /api/v1/auctions/8/imports': () => json(preview) })
    renderApp('/admin/import')
    const ue = userEvent.setup()
    const select = await screen.findByLabelText('Auction')
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3))
    await ue.selectOptions(select, '8')
    await uploadCsv(ue)
    await ue.click(await screen.findByRole('button', { name: 'Next: map columns' }))
    expect(screen.getByRole('radio', { name: /Replace them/ })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /Add to them/ })).toBeChecked()
  })

  it('goes back to the start when the upload has expired', async () => {
    mockApi({
      'POST /api/v1/auctions/7/imports/imp1/validate': () =>
        json({ detail: 'This upload has expired. Please upload the file again.' }, 404),
    })
    const ue = await goToUpload()
    await uploadCsv(ue)
    await ue.click(await screen.findByRole('button', { name: 'Next: map columns' }))
    await ue.click(screen.getByRole('button', { name: 'Check rows' }))
    expect(await screen.findByText('This upload has expired. Please upload the file again.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Upload your player list' })).toBeInTheDocument()
  })

  it('blocks checking until name and base points are mapped, once each', async () => {
    mockApi()
    const ue = await goToUpload()
    await uploadCsv(ue)
    await ue.click(await screen.findByRole('button', { name: 'Next: map columns' }))
    await ue.selectOptions(screen.getByLabelText(/^Tier/), 'Price')
    expect(screen.getByRole('alert')).toHaveTextContent('"Price" is chosen for two fields')
    expect(screen.getByRole('button', { name: 'Check rows' })).toBeDisabled()
  })
})

describe('mappingProblem', () => {
  it('needs name and base points', () => {
    const base = { name: null, base_points: null, category: null, tier: null, captain: null, extras: [] }
    expect(mappingProblem(base)).toMatch(/player names/)
    expect(mappingProblem({ ...base, name: 'N' })).toMatch(/base points/)
    expect(mappingProblem({ ...base, name: 'N', base_points: 'P' })).toBeNull()
  })
})
