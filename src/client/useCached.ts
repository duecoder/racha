import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiFailure } from './api'

type Entry = { data: unknown; at: number }

const store = new Map<string, Entry>()

export function invalidateCached(prefix: string): void {
  for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key)
}

export function useCached<T>(key: string, fetcher: () => Promise<T>, options: { ttl?: number; poll?: number } = {}) {
  const { ttl = 60000, poll } = options
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const [data, setData] = useState<T | null>(() => (store.get(key)?.data as T | undefined) ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<number | null>(() => store.get(key)?.at ?? null)
  const alive = useRef(true)
  const current = useRef(key)
  current.current = key

  const load = useCallback(async () => {
    const requested = key
    setBusy(true)
    try {
      const value = await fetcherRef.current()
      const at = Date.now()
      store.set(requested, { data: value, at })
      if (alive.current && current.current === requested) {
        setData(value)
        setUpdatedAt(at)
        setError(null)
      }
    } catch (failure) {
      if (alive.current && current.current === requested) setError(failure instanceof ApiFailure ? failure.message : 'Não foi possível carregar os dados.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [key])

  useEffect(() => {
    alive.current = true
    const cached = store.get(key)
    setData((cached?.data as T | undefined) ?? null)
    setUpdatedAt(cached?.at ?? null)
    if (!cached || Date.now() - cached.at > ttl) void load()
    const timer = poll ? window.setInterval(() => void load(), poll) : undefined
    return () => {
      alive.current = false
      if (timer) window.clearInterval(timer)
    }
  }, [key, ttl, poll, load])

  return { data, error, busy, updatedAt, reload: load }
}
