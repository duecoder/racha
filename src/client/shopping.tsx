import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ShoppingState } from '../shared/contract'
import { ApiFailure, api } from './api'
import { useApp } from './store'
import { useToast } from './toast'

const POLL_INTERVAL_MS = 30_000

export const buying: { active: boolean; payerId: string | null } = { active: false, payerId: null }

type ShoppingValue = {
  data: ShoppingState | null
  loading: boolean
  failed: boolean
  reload: () => Promise<void>
  mutate: <T>(action: () => Promise<T>) => Promise<T | undefined>
}

const ShoppingContext = createContext<ShoppingValue | null>(null)

export function useShopping(): ShoppingValue {
  const value = useContext(ShoppingContext)
  if (!value) throw new Error('ShoppingProvider ausente')
  return value
}

export function ShoppingProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { setExtraRefresh } = useApp()
  const toast = useToast()
  const [data, setData] = useState<ShoppingState | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const alive = useRef(true)
  const ticket = useRef(0)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const reload = useCallback(async () => {
    ticket.current += 1
    const mine = ticket.current
    setLoading(true)
    try {
      const next = await api.shopping()
      if (alive.current && mine === ticket.current) {
        setData(next)
        setFailed(false)
      }
    } catch (error) {
      if (alive.current && mine === ticket.current && !(error instanceof ApiFailure && error.status === 401)) setFailed(true)
    } finally {
      if (alive.current && mine === ticket.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return undefined
    if (data === null) void reload()
    setExtraRefresh(reload)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, POLL_INTERVAL_MS)
    return () => {
      window.clearInterval(timer)
      setExtraRefresh(null)
    }
  }, [enabled, data === null, reload, setExtraRefresh])

  const mutate = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      try {
        const result = await action()
        await reload()
        return result
      } catch (error) {
        if (error instanceof ApiFailure && error.status === 401) return undefined
        toast.show(error instanceof ApiFailure ? error.message : 'Algo deu errado.', { tone: 'error' })
        return undefined
      }
    },
    [reload, toast],
  )

  const value = useMemo<ShoppingValue>(() => ({ data, loading, failed, reload, mutate }), [data, loading, failed, reload, mutate])
  return <ShoppingContext.Provider value={value}>{children}</ShoppingContext.Provider>
}
