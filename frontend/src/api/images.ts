// Picture uploads: player photos, team logos and background pictures.
// Mirrors backend/app/services/image_service.py. The server accepts any picture format at any
// size (up to 50 MB) and converts it to a small WebP. SVG drawings can't be decoded on the
// server, so the browser turns them into a PNG first.
import { apiFetch } from './client'
import type { Team } from './setup'

/** What the file picker offers. `image/*` covers phones' camera rolls; HEIC is listed for Windows. */
export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.avif'
export const MAX_UPLOAD_MB = 50

function isSvg(file: File): boolean {
  return file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
}

/** Draw an SVG on a canvas and return it as a PNG file. */
async function svgToPng(file: File, maxSide = 2000): Promise<File> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || 1000
    const h = img.naturalHeight || 1000
    const scale = Math.min(1, maxSide / Math.max(w, h)) * Math.max(1, 1000 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('svg')
    return new File([blob], file.name.replace(/\.svg$/i, '.png'), { type: 'image/png' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A friendly message if the file can't be sent at all, else null. Format is checked by the server. */
export function pictureProblem(file: File): string | null {
  if (file.size === 0) return 'That file is empty.'
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return `That file is over ${MAX_UPLOAD_MB} MB. Please pick a smaller one.`
  return null
}

/** The file as form data, with SVG turned into PNG. */
export async function pictureForm(file: File, extra: Record<string, string> = {}): Promise<FormData> {
  let upload = file
  if (isSvg(file)) {
    try {
      upload = await svgToPng(file)
    } catch {
      // Let the server explain that it can't read the file.
    }
  }
  const body = new FormData()
  body.append('file', upload)
  for (const [k, v] of Object.entries(extra)) body.append(k, v)
  return body
}

async function put<T>(path: string, file: File): Promise<T> {
  return apiFetch<T>(path, { method: 'PUT', body: await pictureForm(file) })
}

export function setPlayerPhoto(auctionId: number, playerId: number, file: File): Promise<unknown> {
  return put(`/auctions/${auctionId}/players/${playerId}/photo`, file)
}

export function removePlayerPhoto(auctionId: number, playerId: number): Promise<unknown> {
  return apiFetch(`/auctions/${auctionId}/players/${playerId}/photo`, { method: 'DELETE' })
}

export function setTeamLogo(auctionId: number, teamId: number, file: File): Promise<Team> {
  return put<Team>(`/auctions/${auctionId}/teams/${teamId}/logo`, file)
}

export function removeTeamLogo(auctionId: number, teamId: number): Promise<Team> {
  return apiFetch<Team>(`/auctions/${auctionId}/teams/${teamId}/logo`, { method: 'DELETE' })
}

/** A bidder's logo for the team they own. */
export function setMyTeamLogo(teamId: number, file: File): Promise<Team> {
  return put<Team>(`/me/teams/${teamId}/logo`, file)
}

export function removeMyTeamLogo(teamId: number): Promise<Team> {
  return apiFetch<Team>(`/me/teams/${teamId}/logo`, { method: 'DELETE' })
}
