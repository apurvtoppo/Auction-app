import { CONTROL_ACTIONS, type ControlAction, type LiveState } from '../../api/realtime'

export interface Control {
  action: ControlAction
  label: string
  enabled: boolean
  /** Why the button is off, shown as its hint. */
  hint: string | null
}

const GOING_NEXT = { bidding: 'Going 1', going_1: 'Going 2', going_2: 'Going 3' } as const

/**
 * The auctioneer's main buttons in stage order, with whether each one makes sense right now.
 * This only shapes the buttons: the server still checks every action.
 */
export function stageControls(live: LiveState): Control[] {
  const isLive = live.status === 'live'
  const onStage = live.player !== null
  const hasBids = live.bids.length > 0
  const phase = live.phase
  const goingLabel = phase in GOING_NEXT ? GOING_NEXT[phase as keyof typeof GOING_NEXT] : phase === 'going_3' ? 'Going 3 done' : 'Going 1'
  const goingReady = phase === 'bidding' || phase === 'going_1' || phase === 'going_2'
  const paused = live.status === 'paused'
  // While paused every button is off for the same reason, so say that instead of a stage hint.
  const off = (why: string | null, ok: boolean) => (ok ? null : paused ? 'Paused: press Resume' : why)

  const startBidOk = isLive && phase === 'showing'
  const goingOk = isLive && goingReady && hasBids
  const sellOk = isLive && live.sold_pending
  const unsoldOk = isLive && onStage && !hasBids
  const undoOk = isLive && hasBids && phase !== 'showing' && phase !== 'idle'

  return [
    {
      action: CONTROL_ACTIONS.startBid,
      label: 'Start bid',
      enabled: startBidOk,
      hint: off(onStage ? 'Bidding has started' : 'Show a player first', startBidOk),
    },
    {
      action: CONTROL_ACTIONS.going,
      label: goingLabel,
      enabled: goingOk,
      hint: off(
        phase === 'idle' || phase === 'showing'
          ? 'Start bid first'
          : phase === 'going_3' || phase === 'closed'
            ? 'Press Sell player'
            : 'Waiting for a bid',
        goingOk,
      ),
    },
    {
      action: CONTROL_ACTIONS.sell,
      label: 'Sell player',
      enabled: sellOk,
      hint: off(hasBids ? 'After Going 3' : 'No bids yet', sellOk),
    },
    {
      action: CONTROL_ACTIONS.unsold,
      label: 'Unsold',
      enabled: unsoldOk,
      hint: off(hasBids ? 'Has bids: undo them first' : 'No player on stage', unsoldOk),
    },
    {
      action: CONTROL_ACTIONS.undoBid,
      label: 'Undo bid',
      enabled: undoOk,
      hint: off('No bid to undo', undoOk),
    },
  ]
}

/** Show next player, in the first round only (the unsold round has its own picker). */
export function canShowNext(live: LiveState): boolean {
  return live.status === 'live' && live.phase === 'idle' && live.round === 'first' && live.players_left > 0
}

export function canPickUnsold(live: LiveState): boolean {
  return live.status === 'live' && live.phase === 'idle' && live.round === 'unsold'
}

export function canEnd(live: LiveState): boolean {
  return (live.status === 'live' || live.status === 'paused') && live.phase === 'idle'
}

/** Increment and timer change only between players (the server says the same). */
export function settingsLocked(live: LiveState): boolean {
  return live.phase !== 'idle' || live.status === 'completed'
}
