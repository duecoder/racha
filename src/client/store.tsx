import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Account, GroupState, GroupSummary, JoinInput, MeResponse } from '../shared/contract'
import { ApiFailure, api, isStale, setApiGroup, setUnauthorizedHandler } from './api'
import { navigate, setActiveGroup } from './router'
import { clearShoppingCache } from './shoppingCache'
import { clearLegacyStorage, readLastGroup, writeLastGroup } from './storage'
import { useToast } from './toast'

const PRESENCE_INTERVAL_MS = 45_000

type Phase = 'boot' | 'anonymous' | 'offline' | 'ready'

type AppValue = {
  phase: Phase
  notice: string | null
  account: Account | null
  googleClientId: string | null
  state: GroupState | null
  groups: GroupSummary[] | null
  groupId: string | null
  selectGroup: (id: string | null) => void
  refreshGroups: () => Promise<void>
  createGroup: (name: string, memberName: string) => Promise<GroupSummary>
  join: (token: string, input: JoinInput) => Promise<string>
  meId: string | null
  refreshing: boolean
  online: string[]
  googleLogin: (credential: string) => Promise<void>
  requestCode: (email: string) => Promise<number>
  verifyCode: (email: string, code: string) => Promise<void>
  logout: () => Promise<void>
  deleteAccount: () => Promise<void>
  reloadAccount: () => Promise<void>
  retryBoot: () => void
  setExtraRefresh: (action: (() => Promise<void>) | null) => void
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
  const [groups, setGroups] = useState<GroupSummary[] | null>(null)
  const [groupId, setGroupId] = useState<string | null>(null)
  const groupRef = useRef<string | null>(null)
  const stateCache = useRef(new Map<string, GroupState>())
  const [refreshing, setRefreshing] = useState(false)
  const [online, setOnline] = useState<string[]>([])
  const requestCounter = useRef(0)
  const phaseRef = useRef<Phase>('boot')
  const extraRefresh = useRef<(() => Promise<void>) | null>(null)
  const setExtraRefresh = useCallback((action: (() => Promise<void>) | null) => {
    extraRefresh.current = action
  }, [])

  const updatePhase = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const leave = useCallback(
    (message: string | null) => {
      setAccount(null)
      setState(null)
      stateCache.current.clear()
      clearShoppingCache()
      setGroups(null)
      groupRef.current = null
      setGroupId(null)
      setApiGroup(null)
      setActiveGroup(null)
      setNotice(message)
      updatePhase('anonymous')
    },
    [updatePhase],
  )

  const enter = useCallback(
    async (me: MeResponse, early?: Promise<GroupSummary[]>) => {
      setGoogleClientId(me.googleClientId)
      if (!me.user) {
        leave(null)
        return
      }
      const list = await (early ?? api.groups())
      setAccount(me.user)
      setGroups(list)
      setNotice(null)
      updatePhase('ready')
    },
    [leave, updatePhase],
  )

  const boot = useCallback(async () => {
    clearLegacyStorage()
    updatePhase('boot')
    try {
      const early = readLastGroup() ? api.groups() : undefined
      early?.catch(() => undefined)
      await enter(await api.me(), early)
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 401) leave(null)
      else updatePhase('offline')
    }
  }, [enter, leave, updatePhase])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (phaseRef.current === 'ready') leave('Sua sessão expirou. Entre de novo.')
    })
    void boot()
  }, [boot, leave])

  const refreshGroups = useCallback(async () => {
    if (phaseRef.current !== 'ready') return
    try {
      setGroups(await api.groups())
    } catch {
      return
    }
  }, [])

  const loadState = useCallback(
    async (id: string) => {
      requestCounter.current += 1
      const ticket = requestCounter.current
      setRefreshing(true)
      try {
        const data = await api.state()
        if (ticket === requestCounter.current && groupRef.current === id) {
          stateCache.current.set(id, data)
          setState(data)
        }
      } catch (error) {
        if (error instanceof ApiFailure && error.status === 404 && groupRef.current === id) {
          toast.show('Grupo não encontrado.', { tone: 'error' })
          navigate('/')
        } else if (!(error instanceof ApiFailure && error.status === 401)) {
          toast.show('Não foi possível atualizar agora.', { tone: 'error' })
        }
      } finally {
        if (ticket === requestCounter.current) setRefreshing(false)
      }
    },
    [toast],
  )

  const selectGroup = useCallback(
    (id: string | null) => {
      if (groupRef.current === id) return
      groupRef.current = id
      requestCounter.current += 1
      setApiGroup(id)
      setActiveGroup(id)
      setGroupId(id)
      setState(id ? (stateCache.current.get(id) ?? null) : null)
      setOnline([])
      if (id) {
        writeLastGroup(id)
        void loadState(id)
      } else {
        setRefreshing(false)
        void refreshGroups()
      }
    },
    [loadState, refreshGroups],
  )

  const refresh = useCallback(async () => {
    if (phaseRef.current !== 'ready') return
    const id = groupRef.current
    const extra = extraRefresh.current
    if (id) await Promise.all([loadState(id), refreshGroups(), extra ? extra() : Promise.resolve()])
    else await refreshGroups()
  }, [loadState, refreshGroups])

  const settle = useCallback(async () => {
    const id = groupRef.current
    if (phaseRef.current !== 'ready' || !id) return refresh()
    void refreshGroups()
    void extraRefresh.current?.()
    await loadState(id)
  }, [loadState, refresh, refreshGroups])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  useEffect(() => {
    if (phase !== 'ready' || !groupId) {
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
  }, [phase, groupId])

  const googleLogin = useCallback(async (credential: string) => enter(await api.googleLogin(credential)), [enter])

  const requestCode = useCallback(async (email: string) => (await api.otpRequest(email)).resendIn, [])

  const verifyCode = useCallback(async (email: string, code: string) => enter(await api.otpVerify(email, code)), [enter])

  const createGroup = useCallback(
    async (name: string, memberName: string) => {
      const group = await api.createGroup(name, memberName)
      await refreshGroups()
      return group
    },
    [refreshGroups],
  )

  const join = useCallback(
    async (token: string, input: JoinInput) => {
      const result = await api.joinInvite(token, input)
      await refreshGroups()
      return result.groupId
    },
    [refreshGroups],
  )

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      toast.show('Não foi possível sair agora. Tente de novo.', { tone: 'error' })
      return
    }
    leave(null)
  }, [leave, toast])

  const reloadAccount = useCallback(async () => {
    const [me] = await Promise.all([api.me(), refresh()])
    if (me.user) setAccount(me.user)
  }, [refresh])

  const deleteAccount = useCallback(async () => {
    await api.deleteAccount()
    leave(null)
  }, [leave])

  const mutate = useCallback(
    async <T,>(action: () => Promise<T>, retry?: () => void): Promise<T | undefined> => {
      try {
        const result = await action()
        await settle()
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
        if (isStale(error)) void refresh()
        return undefined
      }
    },
    [refresh, settle, toast],
  )

  const value = useMemo<AppValue>(
    () => ({
      phase,
      notice,
      account,
      googleClientId,
      state,
      groups,
      groupId,
      selectGroup,
      refreshGroups,
      createGroup,
      join,
      meId: state?.viewer?.memberId ?? null,
      refreshing,
      online,
      googleLogin,
      requestCode,
      verifyCode,
      logout,
      deleteAccount,
      reloadAccount,
      retryBoot: () => void boot(),
      setExtraRefresh,
      refresh,
      mutate,
    }),
    [phase, notice, account, googleClientId, state, groups, groupId, selectGroup, refreshGroups, createGroup, join, refreshing, online, googleLogin, requestCode, verifyCode, logout, deleteAccount, reloadAccount, boot, refresh, mutate, setExtraRefresh],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
