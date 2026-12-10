import type { TickerItem, TickerKind } from '../../api/realtime'
import { SKINS, type SkinName } from './skins'

const ICON: Record<TickerKind, string> = {
  info: '📣',
  player: '⚽',
  bid: '💰',
  going: '⏳',
  sold: '🔨',
  unsold: '↩️',
  undo: '↶',
}

/**
 * The live ticker above the chat (SPEC.md section 6): the server's newest lines on what is
 * happening, as a scrolling news strip plus the latest few lines. Text is plain data
 * (React escapes it). With reduced motion the strip stays still.
 */
export function LiveTicker({ items, skin, className = '' }: { items: TickerItem[]; skin: SkinName; className?: string }) {
  const s = SKINS[skin]
  const latest = items[0]
  const strip = items.slice(0, 8)
  return (
    <section aria-label="Live ticker" className={`${s.panel} overflow-hidden p-0 ${className}`}>
      <div className="flex items-center gap-2 px-4 pt-3">
        <span className="flex items-center gap-1.5 rounded bg-red-600 px-2 py-0.5 text-[0.7rem] font-extrabold uppercase tracking-widest text-white">
          <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-white motion-reduce:animate-none" />
          Live
        </span>
        <h2 className={`font-display text-lg font-extrabold ${s.heading}`}>Live ticker</h2>
      </div>
      {latest ? (
        <>
          <p className={`px-4 pt-2 text-base font-semibold ${s.heading}`} aria-live="polite">
            <span aria-hidden className="mr-1.5">{ICON[latest.kind]}</span>
            {latest.text}
          </p>
          <div className={`mt-3 border-t ${s.row} py-2`}>
            <div className="ticker-track flex w-max gap-8 whitespace-nowrap px-4 text-sm motion-reduce:w-auto motion-reduce:flex-wrap motion-reduce:gap-x-6 motion-reduce:gap-y-1 motion-reduce:whitespace-normal">
              {[...strip, ...strip].map((item, i) => (
                <span key={`${item.id}-${i}`} aria-hidden={i >= strip.length} className={`${s.muted} ${i >= strip.length ? 'motion-reduce:hidden' : ''}`}>
                  <span aria-hidden className="mr-1">{ICON[item.kind]}</span>
                  {item.text}
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className={`px-4 py-3 text-sm ${s.muted}`}>Updates appear here as the auction runs.</p>
      )}
    </section>
  )
}
