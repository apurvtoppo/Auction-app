// The four auction themes (SPEC.md section 8): Classic, Stadium Lights (league style), Quiz-show, Retro-arcade.
//
// Each role screen keeps its own layout. It is drawn from one "base" colour family and one
// "accent" family (the auctioneer stage uses zinc + amber, the bidder phone emerald + amber,
// the spectator broadcast indigo/violet + fuchsia). A theme re-tints those families: every
// shade keeps its original lightness and takes the hue and chroma of another palette. Same
// lightness means the same contrast, so text stays readable in every theme; the theme tests
// check the real WCAG ratios for each screen.
import type { CSSProperties } from 'react'

import { fitToSrgb, toCss } from './color'
import { PALETTE, STEPS, type Family, type Oklch } from './palette'

export const THEME_IDS = ['classic', 'ipl', 'quiz', 'retro'] as const
export type ThemeId = (typeof THEME_IDS)[number]

/** Where a theme takes its colours from, and how strong. */
interface Tint {
  from: Family
  /** Multiplies the borrowed chroma: below 1 for calmer backgrounds. */
  chroma: number
}

export interface ThemeDef {
  id: ThemeId
  label: string
  /** One line for the admin's theme picker. */
  blurb: string
  /** Font for big headings and numbers. Body text always stays Inter. */
  displayFont: string
  base: Tint | null
  accent: Tint | null
  /** Sound character: the oscillator shape the synth uses. */
  wave: OscillatorType
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  classic: {
    id: 'classic',
    label: 'Classic',
    blurb: 'Each screen’s own colours.',
    displayFont: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif",
    base: null,
    accent: null,
    wave: 'sine',
  },
  ipl: {
    id: 'ipl',
    label: 'Stadium Lights',
    blurb: 'Night-match navy with saffron, bold condensed type.',
    displayFont: "'Oswald', 'Arial Narrow', ui-sans-serif, sans-serif",
    base: { from: 'blue', chroma: 0.55 },
    accent: { from: 'orange', chroma: 1 },
    wave: 'sawtooth',
  },
  quiz: {
    id: 'quiz',
    label: 'Quiz-show',
    blurb: 'Studio purple with gold, round friendly type.',
    displayFont: "'Fredoka', ui-rounded, ui-sans-serif, sans-serif",
    base: { from: 'purple', chroma: 0.7 },
    accent: { from: 'yellow', chroma: 1 },
    wave: 'triangle',
  },
  retro: {
    id: 'retro',
    label: 'Retro-arcade',
    blurb: 'Dark CRT teal with neon green, pixel type.',
    displayFont: "'VT323', ui-monospace, 'Courier New', monospace",
    base: { from: 'teal', chroma: 0.45 },
    accent: { from: 'lime', chroma: 1 },
    wave: 'square',
  },
}

/** The role screens that follow the auction's theme, and the families each one is built from. */
export type ThemedScreen = 'stage' | 'bidder' | 'broadcast'
export const SCREEN_FAMILIES: Record<ThemedScreen, { base: Family[]; accent: Family[] }> = {
  stage: { base: ['zinc'], accent: ['amber'] },
  bidder: { base: ['emerald'], accent: ['amber'] },
  broadcast: { base: ['indigo', 'violet'], accent: ['fuchsia'] },
}

export function themeOf(id: string | null | undefined): ThemeDef {
  return THEMES[(THEME_IDS as readonly string[]).includes(id ?? '') ? (id as ThemeId) : 'classic']
}

/** One shade of `family` as `theme` draws it on `screen`. */
export function shade(theme: ThemeDef, screen: ThemedScreen, family: Family, step: number): Oklch {
  const index = STEPS.indexOf(step as (typeof STEPS)[number])
  const original = PALETTE[family][index]
  const families = SCREEN_FAMILIES[screen]
  const tint = families.base.includes(family) ? theme.base : families.accent.includes(family) ? theme.accent : null
  if (!tint) return original
  const [, c, h] = PALETTE[tint.from][index]
  return fitToSrgb([original[0], c * tint.chroma, h])
}

/**
 * CSS custom properties that re-tint a screen. Put them on the screen's root element:
 * Tailwind's `bg-zinc-900` and friends read `var(--color-zinc-900)`, so they follow.
 */
export function themeStyle(themeId: string | null | undefined, screen: ThemedScreen): CSSProperties {
  const theme = themeOf(themeId)
  const vars: Record<string, string> = { '--font-display': theme.displayFont }
  const { base, accent } = SCREEN_FAMILIES[screen]
  if (theme.base || theme.accent) {
    for (const family of [...base, ...accent]) {
      for (const step of STEPS) {
        vars[`--color-${family}-${step}`] = toCss(shade(theme, screen, family, step))
      }
    }
  }
  return vars as CSSProperties
}
