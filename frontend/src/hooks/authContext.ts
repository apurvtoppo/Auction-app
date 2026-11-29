import { createContext } from 'react'

import type { User } from '../api/types'

export interface AuthState {
  user: User | null
  /** True while a saved token is being checked on page load. */
  loading: boolean
  /** Username or email; the PIN only for admins, auctioneers and bidders. */
  signIn: (identifier: string, pin?: string) => Promise<User>
  /** Create a spectator profile and log in. */
  signUp: (displayName: string, email: string) => Promise<User>
  /** Log in (or create a profile) with a Google ID token. */
  signInWithGoogle: (credential: string, pin?: string, displayName?: string) => Promise<User>
  signOut: () => void
}

export const AuthContext = createContext<AuthState | null>(null)
