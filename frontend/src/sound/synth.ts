// Auction sounds, synthesised with the Web Audio API: no sound files and no library.
// Each theme gives the notes its own character through the oscillator shape.

type Note = { freq: number; at: number; length: number; gain?: number }

let context: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return null
  context ??= new window.AudioContext()
  return context
}

/** Browsers start audio only after a tap or click: call this from one. */
export function unlockAudio(): void {
  const ctx = audio()
  if (ctx && ctx.state === 'suspended') void ctx.resume()
}

function play(notes: Note[], wave: OscillatorType): void {
  const ctx = audio()
  if (!ctx || ctx.state !== 'running') return
  const start = ctx.currentTime + 0.01
  for (const n of notes) {
    const osc = ctx.createOscillator()
    const amp = ctx.createGain()
    osc.type = wave
    osc.frequency.value = n.freq
    // Square and sawtooth sound much louder than sine at the same gain.
    const peak = (n.gain ?? 0.18) * (wave === 'square' || wave === 'sawtooth' ? 0.45 : 1)
    amp.gain.setValueAtTime(0.0001, start + n.at)
    amp.gain.exponentialRampToValueAtTime(peak, start + n.at + 0.015)
    amp.gain.exponentialRampToValueAtTime(0.0001, start + n.at + n.length)
    osc.connect(amp).connect(ctx.destination)
    osc.start(start + n.at)
    osc.stop(start + n.at + n.length + 0.05)
  }
}

/** A rising fanfare for SOLD. */
export function playSold(wave: OscillatorType): void {
  play(
    [
      { freq: 523.25, at: 0, length: 0.18 },
      { freq: 659.25, at: 0.12, length: 0.18 },
      { freq: 783.99, at: 0.24, length: 0.2 },
      { freq: 1046.5, at: 0.38, length: 0.6, gain: 0.22 },
    ],
    wave,
  )
}

/** Going 1, 2, 3: one knock per step, a little higher each time. */
export function playGoing(step: 1 | 2 | 3, wave: OscillatorType): void {
  const freq = [392, 440, 523.25][step - 1]
  const knocks = Array.from({ length: step }, (_, i) => ({ freq, at: i * 0.16, length: 0.12 }))
  play(knocks, wave)
}

/** The final five seconds: a tick each second, and a low buzz at zero. */
export function playTick(secondsLeft: number, wave: OscillatorType): void {
  if (secondsLeft <= 0) play([{ freq: 196, at: 0, length: 0.5, gain: 0.2 }], wave)
  else play([{ freq: secondsLeft <= 2 ? 1320 : 990, at: 0, length: 0.07, gain: 0.12 }], wave)
}
