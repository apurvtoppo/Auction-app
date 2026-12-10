import type { LiveState } from '../../api/realtime'
import type { Clock } from '../../hooks/useLiveAuction'

/**
 * The clock's last 6 seconds called out big: Going 1, Going 2, Going 3, then SOLD when it
 * reaches zero with a high bid (SPEC v1.5). SOLD still waits for the auctioneer's Sell player.
 */
export function GoingCallBanner({ live, clock, size = 'lg' }: { live: LiveState; clock: Clock; size?: 'md' | 'lg' }) {
  const sold = live.sold_pending && live.high_bid
  if (!clock.call && !sold) return null
  const text = sold ? 'SOLD!' : `Going ${clock.call}…`
  const tone = sold
    ? 'bg-emerald-500 text-emerald-950'
    : clock.call === 3
      ? 'bg-rose-500 text-white'
      : clock.call === 2
        ? 'bg-orange-400 text-orange-950'
        : 'bg-amber-300 text-amber-950'
  return (
    <div
      role="status"
      aria-live="assertive"
      className={`going-pop flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-2xl px-6 text-center font-display font-extrabold uppercase tracking-wide shadow-lg ${tone} ${size === 'lg' ? 'py-4 text-5xl sm:text-6xl' : 'py-2 text-3xl'}`}
      key={text}
    >
      <span>{text}</span>
      {live.high_bid && (
        <span className={`normal-case tracking-normal ${size === 'lg' ? 'text-2xl sm:text-3xl' : 'text-lg'}`}>
          {sold ? `to ${live.high_bid.team_name} for ${live.high_bid.amount.toLocaleString('en-IN')}` : `${live.high_bid.team_name} · ${live.high_bid.amount.toLocaleString('en-IN')}`}
        </span>
      )}
      {sold && <span className={`w-full text-sm font-semibold normal-case tracking-normal opacity-80 ${size === 'lg' ? 'sm:text-base' : ''}`}>Waiting for the auctioneer to press Sell player</span>}
    </div>
  )
}

/** A thin bar showing how much of the clock is left; amber then red in the last 6 seconds. */
export function ClockBar({ clock, className = '', trackClass = 'bg-black/20' }: { clock: Clock; className?: string; trackClass?: string }) {
  if (clock.fraction === null) return null
  const colour = clock.call === null ? 'bg-emerald-400' : clock.call === 3 ? 'bg-rose-500' : 'bg-amber-400'
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full ${trackClass} ${className}`} role="presentation">
      <div className={`h-full rounded-full transition-[width] duration-200 ease-linear ${colour}`} style={{ width: `${clock.fraction * 100}%` }} />
    </div>
  )
}
