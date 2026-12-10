import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { GroupState } from '../shared/contract'
import { ApiFailure, api, setApiKey, setUnauthorizedHandler } from './api'
import { replaceRoute } from './router'
import { storage } from './storage'
import { useToast } from './toast'

const PRESENCE_INTERVAL_MS = 45_000

type Phase = 'boot' | 'locked' | 'offline' | 'ready'

type AppValue = {
  phase: Phase
  notice: string | null
  loginError: string | null
  loggingIn: boolean
  state: GroupState | null
  meId: string | null
  accessKey: string
  refreshing: boolean
  online: string[]
  login: (code: string) => Promise<void>
  logout: () => void
  retryBoot: () => void
  refresh: () => Promise<void>
  setMe: (id: string | null) => void
  mutate: <T>(action: () => Promise<T>, retry?: () => void) => Promise<T | undefined>
}

const AppContext = createContext<AppValue | null>(null)

export function useApp(): AppValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('AppProvider ausente')
  return value
}

function readInviteCode(): string | null {
  const match = /^#k=(.+)$/.exec(window.location.hash)
  if (!match) return null
  try {
    return decodeURIComponent(match[1]!)
  } catch {
    return match[1]!
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const toast = useToast()
  const [phase, setPhase] = useState<Phase>('boot')
  const [notice, setNotice] = useState<string | null>(null)
  const [loginError, setLoginError] = useState<string | null>(null)
  const [loggingIn, setLoggingIn] = useState(false)
  const [state, setState] = useState<GroupState | null>(null)
  const [meId, setMeId] = useState<string | null>(() => storage.getMe())
  const [accessKey, setAccessKey] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [online, setOnline] = useState<string[]>([])
  const requestCounter = useRef(0)
  const phaseRef = useRef<Phase>('boot')

  const updatePhase = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const lock = useCallback(
    (message: string | null) => {
      storage.setKey(null)
      setApiKey('')
      setAccessKey('')
      setState(null)
      setNotice(message)
      updatePhase('locked')
    },
    [updatePhase],
  )

  const enter = useCallback(
    (key: string, data: GroupState) => {
      storage.setKey(key)
      setApiKey(key)
      setAccessKey(key)
      setState(data)
      setNotice(null)
      setLoginError(null)
      updatePhase('ready')
    },
    [updatePhase],
  )

  const boot = useCallback(async () => {
    const invite = readInviteCode()
    const stored = storage.getKey()
    const candidate = invite ?? stored
    if (invite) replaceRoute('/')
    if (!candidate) {
      updatePhase('locked')
      return
    }
    updatePhase('boot')
    try {
      const data = await api.state(candidate)
      enter(candidate, data)
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) {
        lock(invite ? 'O código do convite não é válido.' : 'O código mudou, digite o novo.')
      } else if (error instanceof ApiFailure && error.status === 429) {
        lock(error.message)
      } else if (error instanceof ApiFailure && error.status === 503) {
        lock('O servidor ainda não foi configurado.')
      } else {
        updatePhase('offline')
      }
    }
  }, [enter, lock, updatePhase])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (phaseRef.current === 'ready') lock('O código mudou, digite o novo.')
    })
    void boot()
  }, [boot, lock])

  const refresh = useCallback(async () => {
    if (phaseRef.current !== 'ready') return
    requestCounter.current += 1
    const id = requestCounter.current
    setRefreshing(true)
    try {
      const data = await api.state()
      if (id === requestCounter.current) setState(data)
    } catch (error) {
      if (!(error instanceof ApiFailure && error.status === 401)) {
        toast.show('Não consegui atualizar agora.', { tone: 'error' })
      }
    } finally {
      if (id === requestCounter.current) setRefreshing(false)
    }
  }, [toast])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  useEffect(() => {
    if (phase !== 'ready') {
      setOnline([])
      return undefined
    }
    let active = true
    const ping = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const result = await api.presence(meId)
        if (active) setOnline(result.online)
      } catch {
        return
      }
    }
    void ping()
    const timer = window.setInterval(() => void ping(), PRESENCE_INTERVAL_MS)
    const onVisible = () => void ping()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [phase, meId])

  const login = useCallback(
    async (code: string) => {
      const trimmed = code.trim()
      if (!trimmed) {
        setLoginError('Digite o código de acesso.')
        return
      }
      setLoggingIn(true)
      setLoginError(null)
      try {
        const data = await api.state(trimmed)
        enter(trimmed, data)
      } catch (error) {
        if (error instanceof ApiFailure && error.status === 401) setLoginError('Código inválido.')
        else if (error instanceof ApiFailure) setLoginError(error.message)
        else setLoginError('Algo deu errado.')
      } finally {
        setLoggingIn(false)
      }
    },
    [enter],
  )

  const setMe = useCallback((id: string | null) => {
    storage.setMe(id)
    setMeId(id)
  }, [])

  const logout = useCallback(() => {
    setMe(null)
    lock(null)
  }, [lock, setMe])

  const mutate = useCallback(
    async <T,>(action: () => Promise<T>, retry?: () => void): Promise<T | undefined> => {
      try {
        const result = await action()
        await refresh()
        return result
      } catch (error) {
        if (error instanceof ApiFailure && error.status === 401) return undefined
        const message = error instanceof ApiFailure ? error.message : 'Algo deu errado.'
        const network = error instanceof ApiFailure && error.status === 0
        toast.show(message, {
          tone: 'error',
          actionLabel: network && retry ? 'Tentar de novo' : undefined,
          onAction: network ? retry : undefined,
        })
        return undefined
      }
    },
    [refresh, toast],
  )

  const value = useMemo<AppValue>(
    () => ({
      phase,
      notice,
      loginError,
      loggingIn,
      state,
      meId,
      accessKey,
      refreshing,
      online,
      login,
      logout,
      retryBoot: () => void boot(),
      refresh,
      setMe,
      mutate,
    }),
    [phase, notice, loginError, loggingIn, state, meId, accessKey, refreshing, online, login, logout, boot, refresh, setMe, mutate],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
