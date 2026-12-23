import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ShoppingState } from '../shared/contract'
import { ApiFailure, api, isStale } from './api'
import { readShoppingCache, writeShoppingCache } from './shoppingCache'
import { useApp } from './store'
import { useToast } from './toast'

const POLL_INTERVAL_MS = 30_000

export const buying: { active: boolean; payerId: string | null } = { active: false, payerId: null }

type ItemChange<T> = { itemId: string; action: () => Promise<T>; apply: (state: ShoppingState, result: T) => ShoppingState }

type ShoppingValue = {
  data: ShoppingState | null
  loading: boolean
  failed: boolean
  reload: () => Promise<void>
  mutate: <T>(action: () => Promise<T>) => Promise<T | undefined>
  changeItem: <T>(change: ItemChange<T>) => Promise<T | undefined>
  savingItems: ReadonlySet<string>
}

const ShoppingContext = createContext<ShoppingValue | null>(null)

export function useShopping(): ShoppingValue {
  const value = useContext(ShoppingContext)
  if (!value) throw new Error('ShoppingProvider ausente')
  return value
}

export function ShoppingProvider({ enabled, groupId, children }: { enabled: boolean; groupId: string; children: ReactNode }) {
  const { setExtraRefresh, account } = useApp()
  const cacheKey = `${account?.id ?? ''}:${groupId}`
  const toast = useToast()
  const [data, setData] = useState<ShoppingState | null>(() => readShoppingCache(cacheKey))
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [savingItems, setSavingItems] = useState<ReadonlySet<string>>(() => new Set())
  const saving = useRef(new Set<string>())
  const latest = useRef(data)
  const alive = useRef(true)
  const ticket = useRef(0)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [cacheKey])

  const commit = useCallback(
    (next: ShoppingState) => {
      latest.current = next
      setData(next)
      writeShoppingCache(cacheKey, next)
    },
    [cacheKey],
  )

  const reload = useCallback(async () => {
    ticket.current += 1
    const mine = ticket.current
    setLoading(true)
    try {
      const next = await api.shopping()
      if (alive.current && mine === ticket.current) {
        commit(next)
        setFailed(false)
      }
    } catch (error) {
      if (alive.current && mine === ticket.current && !(error instanceof ApiFailure && error.status === 401)) setFailed(true)
    } finally {
      if (alive.current && mine === ticket.current) setLoading(false)
    }
  }, [commit])

  useEffect(() => {
    if (!enabled) return undefined
    void reload()
    setExtraRefresh(reload)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, POLL_INTERVAL_MS)
    return () => {
      window.clearInterval(timer)
      setExtraRefresh(null)
    }
  }, [enabled, reload, setExtraRefresh])

  const report = useCallback(
    (error: unknown) => {
      if (error instanceof ApiFailure && error.status === 401) return
      toast.show(error instanceof ApiFailure ? error.message : 'Algo deu errado.', { tone: 'error' })
      if (isStale(error)) void reload()
    },
    [toast, reload],
  )

  const mutate = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      try {
        const result = await action()
        await reload()
        return result
      } catch (error) {
        report(error)
        return undefined
      }
    },
    [reload, report],
  )

  const changeItem = useCallback(
    async <T,>({ itemId, action, apply }: ItemChange<T>): Promise<T | undefined> => {
      if (saving.current.has(itemId)) return undefined
      saving.current.add(itemId)
      setSavingItems(new Set(saving.current))
      try {
        const result = await action()
        if (alive.current) {
          if (latest.current) commit(apply(latest.current, result))
          void reload()
        }
        return result
      } catch (error) {
        report(error)
        return undefined
      } finally {
        saving.current.delete(itemId)
        setSavingItems(new Set(saving.current))
      }
    },
    [commit, reload, report],
  )

  const value = useMemo<ShoppingValue>(() => ({ data, loading, failed, reload, mutate, changeItem, savingItems }), [data, loading, failed, reload, mutate, changeItem, savingItems])
  return <ShoppingContext.Provider value={value}>{children}</ShoppingContext.Provider>
}
