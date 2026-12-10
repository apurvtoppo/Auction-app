import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { LiveTicker } from '../components/live/LiveTicker'
import { GoingCallBanner } from '../components/live/GoingCall'
import { goingCall, phaseInfo } from '../hooks/useLiveAuction'
import { liveState } from './fakeSocket'

const high = { team_id: 11, team_name: 'Lions', amount: 140 }

describe('the 60-second clock (SPEC v1.5)', () => {
  it('calls Going 1, 2, 3 in the last 6 seconds once someone has bid', () => {
    const live = liveState({ phase: 'bidding', high_bid: high })
    expect(goingCall(live, 30_000)).toBeNull()
    expect(goingCall(live, 6_001)).toBeNull()
    expect(goingCall(live, 6_000)).toBe(1)
    expect(goingCall(live, 4_000)).toBe(2)
    expect(goingCall(live, 2_000)).toBe(3)
    expect(goingCall(live, 1)).toBe(3)
    expect(goingCall(live, 0)).toBeNull()
    expect(goingCall(liveState({ phase: 'bidding' }), 3_000)).toBeNull() // no bid, no Going
    expect(goingCall(liveState({ phase: 'bidding', high_bid: high, status: 'paused' }), 3_000)).toBeNull()
  })

  it('puts the call in the status pill', () => {
    expect(phaseInfo(liveState({ phase: 'bidding', high_bid: high }), 2)).toEqual({ label: 'Going 2', tone: 'going' })
  })

  it('shows Going, then SOLD waiting for Sell player', () => {
    const clock = { seconds: 3, call: 2 as const, fraction: 0.05 }
    const { rerender } = render(<GoingCallBanner live={liveState({ phase: 'bidding', high_bid: high })} clock={clock} />)
    expect(screen.getByRole('status')).toHaveTextContent('Going 2…Lions · 140')
    rerender(<GoingCallBanner live={liveState({ phase: 'closed', high_bid: high, sold_pending: true })} clock={{ seconds: 0, call: null, fraction: 0 }} />)
    expect(screen.getByRole('status')).toHaveTextContent('SOLD!to Lions for 140Waiting for the auctioneer to press Sell player')
  })
})

describe('live ticker', () => {
  it('shows the newest line first, as plain text', () => {
    const items = [
      { id: 2, at_ms: 2, kind: 'bid' as const, text: 'Lions bids 140 pts for <b>Rafa</b>' },
      { id: 1, at_ms: 1, kind: 'player' as const, text: 'Up next: Rafa' },
    ]
    render(<LiveTicker items={items} skin="stage" />)
    const ticker = screen.getByRole('region', { name: 'Live ticker' })
    expect(within(ticker).getAllByText('Lions bids 140 pts for <b>Rafa</b>')[0]).toBeInTheDocument()
    expect(document.querySelector('b')).toBeNull()
  })

  it('says what will appear before anything happens', () => {
    render(<LiveTicker items={[]} skin="bidder" />)
    expect(screen.getByText('Updates appear here as the auction runs.')).toBeInTheDocument()
  })
})
