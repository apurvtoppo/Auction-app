import type { SoundState } from '../../hooks/useAuctionSounds'
import { soundToggleLabel } from '../../hooks/useAuctionSounds'

/** This device's mute switch. Disabled when the admin has sounds off for the auction. */
export function SoundToggle({ sound, className = '' }: { sound: SoundState; className?: string }) {
  const label = soundToggleLabel(sound)
  const on = sound.allowed && !sound.muted
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1.5 rounded-full border border-current/30 px-3 py-1 text-xs font-semibold hover:bg-current/10 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      aria-pressed={on}
      disabled={!sound.allowed}
      title={sound.allowed ? 'Sound on this device only' : 'The admin has turned sounds off'}
      onClick={() => sound.setMuted(!sound.muted)}
    >
      <span aria-hidden>{on ? '🔊' : '🔇'}</span>
      {label}
    </button>
  )
}
