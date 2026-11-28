import { createContext } from 'react'

import type { User } from '../api/types'

export interface AuthState {
  user: User | null
  /** True while a saved token is being checked on page load. */
  loading: boolean
  signIn: (username: string, pin: string) => Promise<User>
  signOut: () => void
}

export const AuthContext = createContext<AuthState | null>(null)
