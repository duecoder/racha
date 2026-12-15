import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Account, GroupState, MeResponse } from '../shared/contract'
import { ApiFailure, api, setUnauthorizedHandler } from './api'
import { clearLegacyStorage } from './storage'
import { useToast } from './toast'

const PRESENCE_INTERVAL_MS = 45_000

type Phase = 'boot' | 'anonymous' | 'offline' | 'claim' | 'ready'

type AppValue = {
  phase: Phase
  notice: string | null
  account: Account | null
  googleClientId: string | null
  state: GroupState | null
  meId: string | null
  refreshing: boolean
  online: string[]
  googleLogin: (credential: string) => Promise<void>
  requestCode: (email: string) => Promise<number>
  verifyCode: (email: string, code: string) => Promise<void>
  claim: (input: { memberId: string } | { newName: string }) => Promise<void>
  logout: () => Promise<void>
  deleteAccount: () => Promise<void>
  reloadAccount: () => Promise<void>
  retryBoot: () => void
  refresh: () => Promise<void>
  mutate: <T>(action: () => Promise<T>, retry?: () => void) => Promise<T | undefined>
}

const AppContext = createContext<AppValue | null>(null)

export function useApp(): AppValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('AppProvider ausente')
  return value
}

export function AppProvider({ children }: { children: ReactNode }) {
  const toast = useToast()
  const [phase, setPhase] = useState<Phase>('boot')
  const [notice, setNotice] = useState<string | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [googleClientId, setGoogleClientId] = useState<string | null>(null)
  const [state, setState] = useState<GroupState | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [online, setOnline] = useState<string[]>([])
  const requestCounter = useRef(0)
  const phaseRef = useRef<Phase>('boot')

  const updatePhase = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const leave = useCallback(
    (message: string | null) => {
      setAccount(null)
      setState(null)
      setNotice(message)
      updatePhase('anonymous')
    },
    [updatePhase],
  )

  const enter = useCallback(
    async (me: MeResponse) => {
      setGoogleClientId(me.googleClientId)
      if (!me.user) {
        leave(null)
        return
      }
      const data = await api.state()
      setAccount(me.user)
      setState(data)
      setNotice(null)
      updatePhase(me.user.memberId ? 'ready' : 'claim')
    },
    [leave, updatePhase],
  )

  const boot = useCallback(async () => {
    clearLegacyStorage()
    updatePhase('boot')
    try {
      await enter(await api.me())
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) leave(null)
      else updatePhase('offline')
    }
  }, [enter, leave, updatePhase])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (phaseRef.current === 'ready' || phaseRef.current === 'claim') leave('Sua sessão expirou. Entre de novo.')
    })
    void boot()
  }, [boot, leave])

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
        const result = await api.presence()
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
  }, [phase])

  const googleLogin = useCallback(async (credential: string) => enter(await api.googleLogin(credential)), [enter])

  const requestCode = useCallback(async (email: string) => (await api.otpRequest(email)).resendIn, [])

  const verifyCode = useCallback(async (email: string, code: string) => enter(await api.otpVerify(email, code)), [enter])

  const claim = useCallback(
    async (input: { memberId: string } | { newName: string }) => {
      await api.claim(input)
      await enter(await api.me())
    },
    [enter],
  )

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      toast.show('Não consegui sair agora. Tente de novo.', { tone: 'error' })
      return
    }
    leave(null)
  }, [leave, toast])

  const reloadAccount = useCallback(async () => {
    const me = await api.me()
    if (me.user) setAccount(me.user)
    await refresh()
  }, [refresh])

  const deleteAccount = useCallback(async () => {
    await api.deleteAccount()
    leave(null)
  }, [leave])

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
      account,
      googleClientId,
      state,
      meId: account?.memberId ?? null,
      refreshing,
      online,
      googleLogin,
      requestCode,
      verifyCode,
      claim,
      logout,
      deleteAccount,
      reloadAccount,
      retryBoot: () => void boot(),
      refresh,
      mutate,
    }),
    [phase, notice, account, googleClientId, state, refreshing, online, googleLogin, requestCode, verifyCode, claim, logout, deleteAccount, reloadAccount, boot, refresh, mutate],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
