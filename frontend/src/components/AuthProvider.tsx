import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState, type ReactNode } from 'react'

import { fetchMe, login } from '../api/auth'
import { tokenStore } from '../api/client'
import type { User } from '../api/types'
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

  const signIn = useCallback(
    async (username: string, pin: string): Promise<User> => {
      const res = await login(username, pin)
      tokenStore.set(res.access_token)
      queryClient.setQueryData(ME_KEY, res.user)
      setHasToken(true)
      return res.user
    },
    [queryClient],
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
      signOut,
    }),
    [hasToken, me.data, me.isPending, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
