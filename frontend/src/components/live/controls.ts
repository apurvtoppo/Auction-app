import { CONTROL_ACTIONS, type ControlAction, type LiveState } from '../../api/realtime'

export interface Control {
  action: ControlAction
  label: string
  enabled: boolean
  /** Why the button is off, shown as its hint. */
  hint: string | null
}

/**
 * The auctioneer's main buttons in stage order, with whether each one makes sense right now.
 * The 60-second clock replaces the old Going button (SPEC v1.5): Sell player (once someone has
 * bid) and Unsold work at any time while a player is on stage. The server checks every action.
 */
export function stageControls(live: LiveState): Control[] {
  const isLive = live.status === 'live'
  const onStage = live.player !== null
  const hasBids = live.bids.length > 0
  const phase = live.phase
  const started = onStage && phase !== 'showing' && phase !== 'idle'
  const paused = live.status === 'paused'
  // While paused every button is off for the same reason, so say that instead of a stage hint.
  const off = (why: string | null, ok: boolean) => (ok ? null : paused ? 'Paused: press Resume' : why)

  const startBidOk = isLive && phase === 'showing'
  const sellOk = isLive && started && hasBids
  const unsoldOk = isLive && onStage
  const undoOk = isLive && hasBids && started

  return [
    {
      action: CONTROL_ACTIONS.startBid,
      label: 'Start bid',
      enabled: startBidOk,
      hint: off(onStage ? 'Bidding has started' : 'Show a player first', startBidOk),
    },
    {
      action: CONTROL_ACTIONS.sell,
      label: 'Sell player',
      enabled: sellOk,
      hint: off(!onStage ? 'No player on stage' : started ? 'No bids yet' : 'Start bid first', sellOk),
    },
    {
      action: CONTROL_ACTIONS.unsold,
      label: 'Unsold',
      enabled: unsoldOk,
      hint: off('No player on stage', unsoldOk),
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
