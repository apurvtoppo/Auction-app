import { apiFetch } from './client'
import type { TokenResponse, User } from './types'

export function login(username: string, pin: string): Promise<TokenResponse> {
  return apiFetch<TokenResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, pin }),
  })
}

export function fetchMe(): Promise<User> {
  return apiFetch<User>('/auth/me')
}
