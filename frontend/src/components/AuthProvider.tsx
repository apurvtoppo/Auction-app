import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState, type ReactNode } from 'react'

import { fetchMe, googleLogin, login, signup } from '../api/auth'
import { tokenStore } from '../api/client'
import type { TokenResponse, User } from '../api/types'
import { AuthContext, type AuthState } from '../hooks/authContext'

const ME_KEY = ['auth', 'me'] as const

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [hasToken, setHasToken] = useState(() => tokenStore.get() !== null)

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await fetchMe()
      } catch (err) {
        // A stale or invalid token: forget it and show the login page.
        tokenStore.clear()
        setHasToken(false)
        throw err
      }
    },
    enabled: hasToken,
    retry: false,
    staleTime: Infinity,
  })

  const accept = useCallback(
    (res: TokenResponse): User => {
      tokenStore.set(res.access_token)
      queryClient.setQueryData(ME_KEY, res.user)
      setHasToken(true)
      return res.user
    },
    [queryClient],
  )

  const signIn = useCallback(
    async (identifier: string, pin?: string) => accept(await login(identifier, pin)),
    [accept],
  )
  const signUp = useCallback(
    async (displayName: string, email: string) => accept(await signup(displayName, email)),
    [accept],
  )
  const signInWithGoogle = useCallback(
    async (credential: string, pin?: string, displayName?: string) =>
      accept(await googleLogin(credential, pin, displayName)),
    [accept],
  )

  const signOut = useCallback(() => {
    tokenStore.clear()
    setHasToken(false)
    queryClient.removeQueries({ queryKey: ME_KEY })
  }, [queryClient])

  const value = useMemo<AuthState>(
    () => ({
      user: hasToken ? (me.data ?? null) : null,
      loading: hasToken && me.isPending,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
    }),
    [hasToken, me.data, me.isPending, signIn, signUp, signInWithGoogle, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
