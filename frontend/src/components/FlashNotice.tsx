import { useEffect, useState } from 'react'

import { clearNotice, readNotice } from './noticeStore'

/** Shows the message left by setFlashNotice until it's closed, or for 15 seconds. */
export function FlashNotice() {
  const [text, setText] = useState(readNotice)

  useEffect(() => {
    if (!text) return
    const timer = window.setTimeout(() => {
      clearNotice()
      setText(null)
    }, 15000)
    return () => window.clearTimeout(timer)
  }, [text])

  if (!text) return null
  return (
    <div role="status" className="mx-4 mt-4 flex items-start justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-950 shadow-sm ring-1 ring-emerald-200 sm:mx-6">
      <p className="font-medium">✅ {text}</p>
      <button
        type="button"
        aria-label="Close message"
        className="rounded-md px-2 text-emerald-800 hover:bg-emerald-100"
        onClick={() => (clearNotice(), setText(null))}
      >
        ✕
      </button>
    </div>
  )
}
