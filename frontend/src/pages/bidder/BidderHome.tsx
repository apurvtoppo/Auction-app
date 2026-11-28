import { RoleShell } from '../../components/RoleShell'

/** Placeholder mobile-first bidding view. */
export function BidderHome() {
  return (
    <RoleShell title="My team" className="bg-emerald-50 text-emerald-950" barClassName="bg-emerald-700 text-white">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-sm text-emerald-800">Waiting for the auction to start.</p>
        </div>
        <button
          type="button"
          disabled
          className="w-full rounded-2xl bg-emerald-200 py-6 font-display text-3xl font-extrabold text-emerald-900"
        >
          Bid
        </button>
        <p className="text-center text-sm text-emerald-800">Bidding opens when the auctioneer presses Start bid.</p>
      </div>
    </RoleShell>
  )
}
