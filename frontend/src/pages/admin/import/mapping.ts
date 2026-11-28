import type { ColumnMapping, MappingField } from '../../../api/imports'

export const FIELD_INFO: Record<MappingField, { label: string; hint: string; required: boolean }> = {
  name: { label: 'Name', hint: "The player's name", required: true },
  base_points: { label: 'Base points', hint: 'Where bidding starts. Whole number', required: true },
  category: { label: 'Category', hint: 'e.g. Batter, Bowler', required: false },
  tier: { label: 'Tier', hint: 'e.g. A, B, C', required: false },
  captain: { label: 'Captain', hint: 'Yes or No', required: false },
}
export const FIELD_ORDER: MappingField[] = ['name', 'base_points', 'category', 'tier', 'captain']

/** A mapping while it is being edited: required fields may still be empty. */
export type DraftMapping = Record<MappingField, string | null> & { extras: string[] }

export function mappingProblem(m: DraftMapping): string | null {
  if (!m.name) return 'Choose which column holds the player names.'
  if (!m.base_points) return 'Choose which column holds the base points.'
  const used = FIELD_ORDER.map((f) => m[f]).filter((c): c is string => !!c)
  const twice = used.find((c, i) => used.indexOf(c) !== i)
  return twice ? `"${twice}" is chosen for two fields. Pick a different column for one of them.` : null
}

export function toMapping(m: DraftMapping): ColumnMapping {
  return { ...m, name: m.name ?? '', base_points: m.base_points ?? '' }
}
