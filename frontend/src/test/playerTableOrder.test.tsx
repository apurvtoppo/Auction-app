import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { PlayerEntry } from '../api/players'
import { PlayerTable } from '../components/players/PlayerTable'

const entry = (id: number, name: string, extra: Partial<PlayerEntry> = {}): PlayerEntry => ({
  id,
  position: id,
  name,
  category: 'Midfielder',
  tier: 'B',
  base_points: 50,
  is_captain: false,
  attributes: {},
  status: 'available',
  sold_team_id: null,
  sold_team_name: null,
  sold_points: null,
  ...extra,
})

describe('player list in play order', () => {
  it('numbers players by play order and marks players left out', () => {
    render(
      <PlayerTable
        skin="panel"
        players={[
          entry(7, 'Tomas Reyes', { order_no: 1 }),
          entry(2, 'Kofi Mensah', { order_no: 2 }),
          entry(5, 'Luca Bianchi', { left_out: true }),
        ]}
      />,
    )
    expect(screen.getByText('Listed in play order: #1 comes up first.')).toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Players' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('#1')
    expect(rows[0]).toHaveTextContent('Tomas Reyes')
    expect(rows[1]).toHaveTextContent('#2')
    expect(rows[2]).toHaveTextContent('Not in this auction')
  })
})
