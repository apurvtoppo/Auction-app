import type { AuctionStatus } from '../../api/imports'

const STYLES: Record<AuctionStatus, string> = {
  draft: 'bg-amber-100 text-amber-900',
  live: 'bg-emerald-100 text-emerald-900',
  paused: 'bg-sky-100 text-sky-900',
  completed: 'bg-slate-200 text-slate-700',
}

export function StatusBadge({ status }: { status: AuctionStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STYLES[status]}`}>
      {status}
    </span>
  )
}
