import { describe, expect, it } from 'vitest'

import { contrast, WHITE } from '../themes/color'
import type { Family, Oklch } from '../themes/palette'
import { shade, THEME_IDS, THEMES, themeStyle, type ThemedScreen } from '../themes/themes'

type Ref = [Family, number] | 'white'
/** [text, background, minimum ratio]: 4.5 for body text, 3 for large bold text and big numbers. */
type Pair = [Ref, Ref, number]

// The text/background pairs each themed screen actually uses.
const PAIRS: Record<ThemedScreen, Pair[]> = {
  stage: [
    [['zinc', 50], ['zinc', 950], 4.5],
    [['zinc', 100], ['zinc', 900], 4.5],
    [['zinc', 300], ['zinc', 900], 4.5],
    [['zinc', 400], ['zinc', 900], 4.5],
    [['zinc', 200], ['zinc', 800], 4.5],
    [['amber', 400], ['zinc', 950], 4.5],
    [['amber', 300], ['zinc', 900], 4.5],
    [['zinc', 950], ['amber', 400], 4.5],
    [['amber', 950], ['amber', 400], 4.5],
  ],
  bidder: [
    [['emerald', 950], ['emerald', 50], 4.5],
    [['emerald', 950], 'white', 4.5],
    [['emerald', 800], 'white', 4.5],
    [['emerald', 900], ['emerald', 100], 4.5],
    ['white', ['emerald', 700], 4.5],
    ['white', ['emerald', 800], 4.5],
    ['white', ['emerald', 600], 3],
    [['amber', 950], ['amber', 300], 4.5],
  ],
  broadcast: [
    ['white', ['indigo', 950], 4.5],
    [['indigo', 50], ['indigo', 950], 4.5],
    [['indigo', 100], ['indigo', 900], 4.5],
    [['indigo', 200], ['indigo', 900], 4.5],
    [['indigo', 300], ['indigo', 950], 4.5],
    ['white', ['violet', 950], 4.5],
    [['fuchsia', 200], ['indigo', 950], 3],
    [['indigo', 950], ['fuchsia', 400], 4.5],
  ],
}

describe('themes', () => {
  for (const id of THEME_IDS) {
    for (const screen of Object.keys(PAIRS) as ThemedScreen[]) {
      it(`${id} keeps text readable on the ${screen} screen`, () => {
        const pick = (ref: Ref): Oklch => (ref === 'white' ? WHITE : shade(THEMES[id], screen, ref[0], ref[1]))
        for (const [fg, bg, min] of PAIRS[screen]) {
          const ratio = contrast(pick(fg), pick(bg))
          expect(ratio, `${JSON.stringify(fg)} on ${JSON.stringify(bg)}`).toBeGreaterThanOrEqual(min)
        }
      })
    }
  }

  it('classic leaves the colours alone and only sets the font', () => {
    expect(Object.keys(themeStyle('classic', 'stage'))).toEqual(['--font-display'])
    expect(Object.keys(themeStyle('unknown', 'stage'))).toEqual(['--font-display'])
  })

  it('a theme re-tints the screen’s own families only', () => {
    const vars = themeStyle('ipl', 'stage') as Record<string, string>
    expect(vars['--color-zinc-900']).toMatch(/^oklch\(/)
    expect(vars['--color-amber-400']).toMatch(/^oklch\(/)
    expect(vars['--color-indigo-900']).toBeUndefined()
    expect(vars['--font-display']).toContain('Oswald')
  })
})
