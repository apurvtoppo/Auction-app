// Colour maths for themes: OKLCH to sRGB, gamut fitting and WCAG contrast. No dependencies.
import type { Oklch } from './palette'

type Rgb = [r: number, g: number, b: number]

/** OKLCH (L in %, C, H in degrees) to linear-light sRGB. Channels may fall outside 0..1. */
export function oklchToLinearRgb([lPct, c, h]: Oklch): Rgb {
  const L = lPct / 100
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4)

/** The same lightness and hue, with chroma lowered until the colour fits sRGB. */
export function fitToSrgb(colour: Oklch): Oklch {
  const [l, c, h] = colour
  if (inGamut(oklchToLinearRgb(colour))) return colour
  let lo = 0
  let hi = c
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (inGamut(oklchToLinearRgb([l, mid, h]))) lo = mid
    else hi = mid
  }
  return [l, lo, h]
}

/** WCAG relative luminance of an in-gamut colour. */
export function luminance(colour: Oklch): number {
  const [r, g, b] = oklchToLinearRgb(fitToSrgb(colour)).map((v) => Math.min(1, Math.max(0, v)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two colours (1 to 21). */
export function contrast(a: Oklch, b: Oklch): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export function toCss([l, c, h]: Oklch): string {
  return `oklch(${l.toFixed(1)}% ${c.toFixed(3)} ${h.toFixed(1)})`
}

export const WHITE: Oklch = [100, 0, 0]
