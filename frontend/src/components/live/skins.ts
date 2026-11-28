/**
 * Colour sets for the shared live panels, one per role screen, so each screen keeps its own
 * look while sharing the same components. Every pair here keeps body text at WCAG AA contrast.
 */
export interface Skin {
  panel: string
  heading: string
  muted: string
  row: string
  chip: string
  input: string
  button: string
  ghostButton: string
  highlight: string
}

export type SkinName = 'stage' | 'bidder' | 'broadcast' | 'panel'

export const SKINS: Record<SkinName, Skin> = {
  stage: {
    panel: 'rounded-2xl border border-zinc-800 bg-zinc-900/80',
    heading: 'text-zinc-50',
    muted: 'text-zinc-400',
    row: 'border-zinc-800',
    chip: 'bg-zinc-800 text-zinc-200',
    input: 'border-zinc-700 bg-zinc-950 text-zinc-50 placeholder:text-zinc-500 focus:border-amber-400',
    button: 'bg-amber-400 text-zinc-950 hover:bg-amber-300',
    ghostButton: 'text-zinc-300 hover:bg-zinc-800',
    highlight: 'ring-2 ring-amber-400',
  },
  bidder: {
    panel: 'rounded-2xl bg-white shadow-sm',
    heading: 'text-emerald-950',
    muted: 'text-emerald-800',
    row: 'border-emerald-100',
    chip: 'bg-emerald-100 text-emerald-900',
    input: 'border-emerald-300 bg-white text-emerald-950 placeholder:text-emerald-700/60 focus:border-emerald-600',
    button: 'bg-emerald-700 text-white hover:bg-emerald-600',
    ghostButton: 'text-emerald-800 hover:bg-emerald-50',
    highlight: 'ring-2 ring-emerald-600',
  },
  broadcast: {
    panel: 'rounded-2xl border border-white/10 bg-indigo-900/50 backdrop-blur',
    heading: 'text-white',
    muted: 'text-indigo-200',
    row: 'border-white/10',
    chip: 'bg-white/10 text-indigo-50',
    input: 'border-white/20 bg-indigo-950/60 text-white placeholder:text-indigo-300 focus:border-fuchsia-300',
    button: 'bg-fuchsia-400 text-indigo-950 hover:bg-fuchsia-300',
    ghostButton: 'text-indigo-100 hover:bg-white/10',
    highlight: 'ring-2 ring-fuchsia-300',
  },
  panel: {
    panel: 'rounded-xl bg-white shadow-sm',
    heading: 'text-slate-900',
    muted: 'text-slate-600',
    row: 'border-slate-100',
    chip: 'bg-slate-100 text-slate-800',
    input: 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-indigo-500',
    button: 'bg-indigo-600 text-white hover:bg-indigo-500',
    ghostButton: 'text-slate-700 hover:bg-slate-100',
    highlight: 'ring-2 ring-indigo-500',
  },
}
