// Mirrors backend/app/routers/appearance.py. Keep the two in step.
import { apiFetch } from './client'
import { pictureForm } from './images'

export interface Background {
  key: string
  label: string
  url: string
  builtin: boolean
}

export interface Appearance {
  background: Background | null
}

export interface BackgroundChoices {
  active_key: string
  choices: Background[]
  max_upload_mb: number
}

export const NO_BACKGROUND = 'none'

/** The active background. Public: the login page shows it too. */
export function getAppearance(): Promise<Appearance> {
  return apiFetch<Appearance>('/appearance')
}

export function listBackgrounds(): Promise<BackgroundChoices> {
  return apiFetch<BackgroundChoices>('/appearance/backgrounds')
}

export function chooseBackground(key: string): Promise<Appearance> {
  return apiFetch<Appearance>('/appearance/background', { method: 'PUT', body: JSON.stringify({ key }) })
}

/** Any picture format and size; the server converts it (SVG is turned into PNG here first). */
export async function uploadBackground(file: File, label: string): Promise<Background> {
  const body = await pictureForm(file, { label })
  return apiFetch<Background>('/appearance/backgrounds', { method: 'POST', body })
}

export function deleteBackground(key: string): Promise<void> {
  const id = key.replace(/^upload:/, '')
  return apiFetch<void>(`/appearance/backgrounds/${id}`, { method: 'DELETE' })
}
