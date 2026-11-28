// Turns the rules form into an update for the server. Kept apart so it can be tested.
import type { AuctionRules, RulesUpdate, Theme } from '../../../api/setup'

export interface TierRow {
  key: number
  name: string
  limit: string
}

export interface Draft {
  name: string
  theme: string
  soundsEnabled: boolean
  startingPoints: string
  applyToTeams: boolean
  increment: string
  timerEnabled: boolean
  timerSeconds: string
  lateReset: boolean
  lateResetSeconds: string
  minPlayers: string
  maxPlayers: string
  tiers: TierRow[]
}

let nextKey = 1

/** A unique React key for a new tier row. */
export function newTierKey(): number {
  return nextKey++
}

export function draftFrom(a: AuctionRules): Draft {
  return {
    name: a.name,
    theme: a.theme,
    soundsEnabled: a.sounds_enabled,
    startingPoints: String(a.starting_points),
    applyToTeams: false,
    increment: String(a.increment),
    timerEnabled: a.timer_enabled,
    timerSeconds: String(a.timer_seconds),
    lateReset: a.late_bid_reset_seconds !== null,
    lateResetSeconds: String(a.late_bid_reset_seconds ?? 5),
    minPlayers: String(a.min_players),
    maxPlayers: String(a.max_players),
    tiers: Object.entries(a.tier_limits).map(([name, limit]) => ({ key: newTierKey(), name, limit: String(limit) })),
  }
}

const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN)

/** Turn the form into the changed fields, or an error message for the first bad field. */
export function buildRulesUpdate(a: AuctionRules, d: Draft): RulesUpdate | string {
  const numbers = {
    starting_points: whole(d.startingPoints),
    increment: whole(d.increment),
    timer_seconds: whole(d.timerSeconds),
    min_players: whole(d.minPlayers),
    max_players: whole(d.maxPlayers),
  }
  for (const [field, value] of Object.entries(numbers)) {
    if (Number.isNaN(value)) return `${field.replace('_', ' ')} must be a whole number.`
  }
  const late = d.lateReset ? whole(d.lateResetSeconds) : null
  if (Number.isNaN(late)) return 'Late-bid reset must be a whole number of seconds.'
  const tiers: Record<string, number> = {}
  for (const row of d.tiers) {
    const name = row.name.trim()
    if (!name) return 'Every tier needs a name.'
    const limit = whole(row.limit)
    if (Number.isNaN(limit)) return `The limit for tier ${name} must be a whole number.`
    tiers[name] = limit
  }

  const update: RulesUpdate = {}
  if (d.name.trim() !== a.name) update.name = d.name.trim()
  if (d.theme !== a.theme) update.theme = d.theme as Theme
  if (d.soundsEnabled !== a.sounds_enabled) update.sounds_enabled = d.soundsEnabled
  if (numbers.starting_points !== a.starting_points) update.starting_points = numbers.starting_points
  if (d.applyToTeams) {
    update.starting_points = numbers.starting_points
    update.apply_points_to_all_teams = true
  }
  if (numbers.increment !== a.increment) update.increment = numbers.increment
  if (d.timerEnabled !== a.timer_enabled) update.timer_enabled = d.timerEnabled
  if (numbers.timer_seconds !== a.timer_seconds) update.timer_seconds = numbers.timer_seconds
  if (late !== a.late_bid_reset_seconds) update.late_bid_reset_seconds = late
  if (numbers.min_players !== a.min_players) update.min_players = numbers.min_players
  if (numbers.max_players !== a.max_players) update.max_players = numbers.max_players
  if (JSON.stringify(tiers) !== JSON.stringify(a.tier_limits)) update.tier_limits = tiers
  return update
}

