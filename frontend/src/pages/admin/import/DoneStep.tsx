import { Link } from 'react-router-dom'

import type { ImportResult } from '../../../api/imports'
import { card, primaryButton, secondaryButton } from '../ui'

/** Step 5: what happened. */
export function DoneStep({
  result,
  auctionId,
  auctionName,
  onAgain,
}: {
  result: ImportResult
  auctionId: number | null
  auctionName: string
  onAgain: () => void
}) {
  return (
    <section className={`${card} text-center`} aria-labelledby="done-h">
      <div className="text-5xl" aria-hidden>
        ✅
      </div>
      <h3 id="done-h" className="mt-2 font-display text-2xl font-extrabold">
        {result.imported} {result.imported === 1 ? 'player' : 'players'} imported
      </h3>
      <p className="mt-1 text-slate-600">
        {auctionName} now has <strong className="text-slate-900">{result.total_players}</strong> players
        {result.mode === 'replace' ? ' (the old list was replaced).' : '.'}
      </p>
      {(result.skipped_errors > 0 || result.skipped_duplicates > 0) && (
        <p className="mt-3 text-sm text-slate-600">
          Skipped: {result.skipped_errors} with errors, {result.skipped_duplicates} duplicates. Fix them in the file and import
          again with “Add to them”.
        </p>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {auctionId !== null && (
          <Link to={`/admin/players/${auctionId}`} className={secondaryButton}>
            See the player list
          </Link>
        )}
        <button type="button" className={primaryButton} onClick={onAgain}>
          Import another file
        </button>
      </div>
    </section>
  )
}
