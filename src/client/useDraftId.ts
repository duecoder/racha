import { useMemo, useRef } from 'react'
import { ApiFailure } from './api'

export type DraftId = {
  renew: () => void
  matches: (id: string) => boolean
  send: <T>(create: (id: string) => Promise<T>) => Promise<T>
}

export function useDraftId(): DraftId {
  const current = useRef<string | null>(null)
  return useMemo(
    () => ({
      renew: () => {
        current.current = null
      },
      matches: (id) => current.current === id,
      send: async (create) => {
        current.current ??= crypto.randomUUID()
        try {
          return await create(current.current)
        } catch (error) {
          if (error instanceof ApiFailure && error.code === 'already_removed') current.current = null
          throw error
        }
      },
    }),
    [],
  )
}
