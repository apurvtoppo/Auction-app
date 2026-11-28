import { ApiError } from './client'

/** The server's human-readable message, or a friendly fallback. */
export function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
}
