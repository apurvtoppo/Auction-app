import { RoleShell } from '../../components/RoleShell'

/** Placeholder big-screen stage view. */
export function AuctioneerStage() {
  return (
    <RoleShell title="Auctioneer stage" className="bg-zinc-950 text-zinc-100" barClassName="bg-black/60 border-b border-amber-500/30">
      <div className="mx-auto flex max-w-5xl flex-col items-center py-16 text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.3em] text-amber-400">Stage</p>
        <h2 className="mt-4 font-display text-5xl font-extrabold sm:text-7xl">No player on stage</h2>
        <p className="mt-6 text-xl text-zinc-400">Controls for Show player, Start bid and Going 1/2/3 arrive with the bidding engine.</p>
      </div>
    </RoleShell>
  )
}
