import { useQuery } from '@tanstack/react-query'

import { getAppearance, type Background } from '../api/appearance'

export const APPEARANCE_KEY = ['appearance'] as const

/** The app-wide background picture the admin chose, or null (none, or still loading). */
export function useBackground(): Background | null {
  const query = useQuery({
    queryKey: APPEARANCE_KEY,
    queryFn: getAppearance,
    staleTime: 5 * 60_000,
    retry: false,
  })
  return query.data?.background ?? null
}
