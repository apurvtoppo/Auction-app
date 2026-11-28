import type { ReactNode } from 'react'

export function FullPageMessage({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center p-6 text-slate-500" role="status">
      {children}
    </div>
  )
}
