// Mirrors backend/app/routers/auth.py. Keep the two in step.
import { apiFetch } from './client'
import type { TokenResponse, User } from './types'

export interface AuthConfig {
  signup_enabled: boolean
  google_client_id: string | null
}

/** Username or email, plus the PIN for admins, auctioneers and bidders. */
export function login(identifier: string, pin?: string): Promise<TokenResponse> {
  return apiFetch<TokenResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: identifier, pin: pin || null }),
  })
}

/** Create a spectator profile. No PIN. */
export function signup(displayName: string, email: string): Promise<TokenResponse> {
  return apiFetch<TokenResponse>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ display_name: displayName, email }),
  })
}

/** Sign in (or sign up) with the ID token from Google Identity Services. */
export function googleLogin(credential: string, pin?: string, displayName?: string): Promise<TokenResponse> {
  return apiFetch<TokenResponse>('/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential, pin: pin || null, display_name: displayName || null }),
  })
}

export function authConfig(): Promise<AuthConfig> {
  return apiFetch<AuthConfig>('/auth/config')
}

export function fetchMe(): Promise<User> {
  return apiFetch<User>('/auth/me')
}
