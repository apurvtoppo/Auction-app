import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'

import type { LiveState } from '../api/realtime'
import { playGoing, playSold, playTick, unlockAudio } from '../sound/synth'
import { themeOf } from '../themes/themes'
import { useLastOutcome } from './useLiveAuction'

const MUTE_KEY = 'auction.sound.muted'
const listeners = new Set<() => void>()

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

/** This device's own mute switch (SPEC.md section 8), remembered in the browser. */
export function useDeviceMute(): [boolean, (muted: boolean) => void] {
  const muted = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    readMuted,
    () => false,
  )
  const setMuted = useCallback((value: boolean) => {
    try {
      localStorage.setItem(MUTE_KEY, value ? '1' : '0')
    } catch {
      // Private mode: the switch still works until the page reloads.
    }
    if (!value) unlockAudio()
    listeners.forEach((cb) => cb())
  }, [])
  return [muted, setMuted]
}

export interface SoundState {
  /** The admin turned sounds on for this auction. */
  allowed: boolean
  muted: boolean
  setMuted: (muted: boolean) => void
}

/**
 * Plays the auction's sounds from the server's state: a fanfare on SOLD, a knock for each
 * Going step, and a tick for each of the last 5 seconds on the clock. Nothing plays when the
 * admin has sounds off for the auction or this device is muted.
 */
export function useAuctionSounds(live: LiveState, seconds: number | null): SoundState {
  const [muted, setMuted] = useDeviceMute()
  const allowed = live.sounds_enabled
  const on = allowed && !muted
  const wave = themeOf(live.theme).wave
  const outcome = useLastOutcome(live)

  // Browsers keep audio locked until the first tap; unlock on the first one anywhere.
  useEffect(() => {
    if (!on) return
    const unlock = () => unlockAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [on])

  useEffect(() => {
    if (on && outcome?.kind === 'sold') playSold(wave)
  }, [on, outcome, wave])

  const phase = live.phase
  const lastPhase = useRef(phase)
  useEffect(() => {
    const changed = lastPhase.current !== phase
    lastPhase.current = phase
    if (!on || !changed) return
    if (phase === 'going_1') playGoing(1, wave)
    else if (phase === 'going_2') playGoing(2, wave)
    else if (phase === 'going_3') playGoing(3, wave)
  }, [on, phase, wave])

  const running = Boolean(live.timer.running)
  const lastSecond = useRef(seconds)
  useEffect(() => {
    const changed = lastSecond.current !== seconds
    lastSecond.current = seconds
    if (!on || !changed || seconds === null || seconds > 5) return
    if (running || seconds === 0) playTick(seconds, wave)
  }, [on, running, seconds, wave])

  return { allowed, muted, setMuted }
}

/** The words on the sound button. */
export function soundToggleLabel(sound: Pick<SoundState, 'allowed' | 'muted'>): string {
  if (!sound.allowed) return 'Sounds off for this auction'
  return sound.muted ? 'Sound off' : 'Sound on'
}
