import { BarChart3, LayoutDashboard, Download, Home, ListChecks, MessageSquare, MoreVertical, Plus, RefreshCw, Settings, Share2, CalendarCheck, Users, LayoutGrid } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useExport, useInvite } from '../actions'
import { groupPath, inGroup, lastListasPlace, navigate, openAdmin, openGlobalSheet, openSheet } from '../router'
import { readLastGroup } from '../storage'
import { useApp } from '../store'
import { Avatar } from './Avatar'
import { GroupSwitcher } from './GroupSwitcher'
import { Logo } from './Logo'
import { OnlineBubbles } from './OnlineBubbles'
import { RefreshIndicator } from './RefreshIndicator'
import { ListSkeleton, ShoppingHomeSkeleton, SummarySkeleton } from './Skeleton'
import { usePullToRefresh } from './usePullToRefresh'
import { Wordmark } from './Wordmark'

const TABS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: '/', label: 'Resumo', icon: Home },
  { path: '/listas', label: 'Listas', icon: CalendarCheck },
  { path: '/pessoas', label: 'Pessoas', icon: Users },
]

type Tab = (typeof TABS)[number]

function TabLink({ tab, active, href }: { tab: Tab; active: boolean; href: string }) {
  const Icon = tab.icon
  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      aria-label={tab.label}
      title={tab.label}
      className="flex size-[52px] items-center justify-center"
    >
      <span
        className={`inline-flex size-[52px] items-center justify-center rounded-full ${
          active ? 'bg-brand/14 text-brand' : 'text-muted'
        }`}
      >
        <Icon size={24} strokeWidth={active ? 2.4 : 2} />
      </span>
    </a>
  )
}

function GroupsTab({ active }: { active: boolean }) {
  return (
    <a href="#/" aria-current={active ? 'page' : undefined} aria-label="Grupos" title="Grupos" className="flex size-[52px] items-center justify-center">
      <span
        className={`inline-flex size-[52px] items-center justify-center rounded-full ${active ? 'bg-brand/14 text-brand' : 'text-muted'}`}
      >
        <LayoutGrid size={24} strokeWidth={active ? 2.4 : 2} />
      </span>
    </a>
  )
}

function Menu({ global }: { global: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const { account, state } = useApp()
  const exportData = useExport(state?.groupName ?? 'grupo')

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const item = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] text-ink hover:bg-ink/6'

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised hover:bg-overlay"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical size={20} />
      </button>
      {open ? (
        <div role="menu" className="card absolute right-0 z-30 mt-1 w-64 bg-overlay p-1.5 text-ink ring-1 ring-white/12 shadow-[0_16px_48px_rgba(0,0,0,0.85)]">
          {account ? (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false)
                if (global) openGlobalSheet('/perfil')
                else openSheet('/perfil')
              }}
            >
              <span className="inline-flex size-7 shrink-0 items-center justify-center">
                <Avatar name={account.name} src={account.avatar} size={28} />
              </span>
              Meu perfil
            </button>
          ) : null}
          {global ? null : (
            <>
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  setOpen(false)
                  navigate(inGroup('/painel'))
                }}
              >
                <span className="inline-flex size-7 shrink-0 items-center justify-center">
                  <BarChart3 size={20} />
                </span>
                Painel do grupo
              </button>
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  setOpen(false)
                  navigate(inGroup('/atividade'))
                }}
              >
                <span className="inline-flex size-7 shrink-0 items-center justify-center">
                  <ListChecks size={20} />
                </span>
                Atividade
              </button>
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  setOpen(false)
                  openSheet('/config')
                }}
              >
                <span className="inline-flex size-7 shrink-0 items-center justify-center">
                    <Settings size={20} />
                  </span>
                  Gerenciar grupo
              </button>
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  setOpen(false)
                  void exportData()
                }}
              >
                <span className="inline-flex size-7 shrink-0 items-center justify-center">
                    <Download size={20} />
                  </span>
                  Baixar dados (JSON)
              </button>
            </>
          )}
          {account ? (
            <>
              <div role="separator" className="my-1 h-px bg-ink/10" />
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false)
                if (global) openGlobalSheet('/feedback')
                else openSheet('/feedback')
              }}
            >
              <span className="inline-flex size-7 shrink-0 items-center justify-center">
                <MessageSquare size={20} />
              </span>
              Enviar feedback
            </button>
            </>
          ) : null}
          {account?.isAdmin ? (
            <>
              <div role="separator" className="my-1 h-px bg-ink/10" />
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false)
                openAdmin()
              }}
            >
              <span className="inline-flex size-7 shrink-0 items-center justify-center">
                <LayoutDashboard size={20} />
              </span>
              Back Office
            </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

type Props = {
  activeTab: string
  children: ReactNode
  global?: boolean
}

export function Layout({ activeTab, children, global = false }: Props) {
  const { state, meId, account, refresh, groups, groupId } = useApp()
  const lastId = readLastGroup()
  const target = global ? (groups?.find((group) => group.id === lastId) ?? groups?.[0] ?? null) : null
  const tabGroupId = target?.id ?? groupId
  const tabHref = (path: string) => {
    const inner = path === '/listas' && tabGroupId && (global || activeTab !== '/listas') ? lastListasPlace(tabGroupId) : path
    return `#${target ? groupPath(target.id, inner) : inGroup(inner)}`
  }
  const noGroup = global && groups !== null && groups.length === 0
  const newExpense = () => (target ? navigate(groupPath(target.id, '/despesa')) : openSheet('/despesa'))
  const expenseBlocked = global ? target?.archived === true : state?.archived === true
  const invite = useInvite()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const runRefresh = () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    void Promise.all([refresh(), new Promise((resolve) => window.setTimeout(resolve, 800))]).finally(() => {
      busyRef.current = false
      setBusy(false)
    })
  }
  const { pull, pulling } = usePullToRefresh(runRefresh, !busy)
  const shift = busy ? 56 : pull
  const shiftStyle = shift > 0 ? { transform: `translateY(${shift}px)`, transition: pulling ? 'none' : 'transform 220ms ease-out' } : undefined
  const me = state?.members.find((member) => member.id === meId)
  const archived = !global && state?.archived === true

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-surface p-4 lg:flex">
        <div className="mb-6 flex items-center gap-3 px-2 text-ink">
          <Logo size={44} />
          <Wordmark height={20} />
        </div>
        {global ? null : <GroupSwitcher className="mb-4" />}
        {noGroup ? null : (
          <button
            type="button"
            className="btn-primary mb-4 w-full disabled:cursor-not-allowed disabled:opacity-40"
            disabled={expenseBlocked}
            title={expenseBlocked ? 'Grupo arquivado: somente leitura' : undefined}
            onClick={newExpense}
          >
            <Plus size={18} /> Nova despesa
          </button>
        )}
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {(noGroup ? [] : TABS).map(({ path, label, icon: Icon }) => {
            const active = activeTab === path
            return (
              <a
                key={path}
                href={tabHref(path)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-[15px] font-semibold ${
                  active ? 'bg-brand/12 text-brand' : 'text-muted hover:bg-ink/6 hover:text-ink'
                }`}
              >
                <Icon size={20} /> {label}
              </a>
            )
          })}
          {noGroup ? null : (
            <a
              href={tabHref('/atividade')}
              aria-current={activeTab === '/atividade' ? 'page' : undefined}
              className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-[15px] font-semibold ${
                activeTab === '/atividade' ? 'bg-brand/12 text-brand' : 'text-muted hover:bg-ink/6 hover:text-ink'
              }`}
            >
              <ListChecks size={20} /> Atividade
            </a>
          )}
          <a
            href="#/"
            aria-current={global ? 'page' : undefined}
            className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-[15px] font-semibold ${
              global ? 'bg-brand/12 text-brand' : 'text-muted hover:bg-ink/6 hover:text-ink'
            }`}
          >
            <LayoutGrid size={20} /> Grupos
          </a>
        </nav>
        {account ? (
          <button
            type="button"
            className="mt-auto flex min-h-11 w-full items-center gap-3 rounded-full px-2 text-left hover:bg-ink/6"
            onClick={() => (global ? openGlobalSheet('/perfil') : openSheet('/perfil'))}
            aria-label="Meu perfil"
          >
            <Avatar name={me?.name ?? account.name} src={account.avatar ?? me?.avatar} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{me?.name ?? account.name}</span>
              <span className="block text-xs text-muted">Meu perfil</span>
            </span>
          </button>
        ) : null}
      </aside>

      <RefreshIndicator pull={pull} busy={busy} />

      <div style={shiftStyle}>
        {archived ? (
          <p className="bg-raised px-4 py-2 text-center text-sm text-muted" role="status">
            Grupo arquivado: somente leitura.
          </p>
        ) : null}
        <header className="app-header text-ink">
          <div className="mx-auto flex max-w-[1100px] items-center gap-2 px-4 py-2 lg:px-8 lg:py-5">
            <h1 className="sr-only">{global ? 'Grupos' : (state?.groupName ?? 'Racha')}</h1>
            <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-ink lg:hidden">
              <Logo size={32} />
              <Wordmark height={18} />
            </div>
            <p className="hidden min-w-0 flex-1 truncate text-2xl font-bold lg:block">{global ? 'Seus grupos' : (state?.groupName ?? 'Racha')}</p>
            <OnlineBubbles global={global} />
            <button
              type="button"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised hover:bg-overlay"
              onClick={runRefresh}
              aria-label="Atualizar"
              aria-busy={busy}
            >
              <RefreshCw size={18} className={busy ? 'animate-spin text-brand' : ''} />
            </button>
            {global ? null : (
            <button
              type="button"
              className="hidden min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-brand/12 px-3 text-[15px] font-semibold text-brand hover:bg-brand/20 lg:inline-flex"
              onClick={invite}
              aria-label="Convidar"
            >
              <Share2 size={18} /> <span>Convidar</span>
            </button>
            )}
            <Menu global={global} />
          </div>
        </header>

        <main className={`mx-auto max-w-[640px] px-4 pt-4 md:pt-6 lg:max-w-[1100px] lg:px-8 lg:pb-12 ${noGroup ? 'pb-8' : 'pb-36'}`}>
          {global ? null : <GroupSwitcher className="mb-3 lg:hidden" />}
          {busy ? activeTab === '/' || global ? <SummarySkeleton /> : activeTab === '/listas' ? <ShoppingHomeSkeleton /> : <ListSkeleton /> : null}
          <div className={busy ? 'hidden' : undefined}>{children}</div>
        </main>
      </div>

      {noGroup ? null : (
      <nav
        aria-label="Principal"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] lg:hidden"
      >
        <div className="floating-bar pointer-events-auto mx-auto flex w-fit items-center gap-3 rounded-full bg-raised/92 p-2 ring-1 ring-white/10 backdrop-blur-xl">
          {TABS.slice(0, 2).map((tab) => (
            <TabLink key={tab.path} tab={tab} href={tabHref(tab.path)} active={!global && activeTab === tab.path} />
          ))}
          <div className="flex size-[52px] items-center justify-center">
            <button
              type="button"
              aria-label="Nova despesa"
              disabled={expenseBlocked}
              className="inline-flex size-[52px] items-center justify-center rounded-full bg-brand text-on-brand shadow-glow hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none disabled:hover:bg-brand"
              onClick={newExpense}
            >
              <Plus size={26} strokeWidth={2.6} />
            </button>
          </div>
          <TabLink tab={TABS[2]!} href={tabHref(TABS[2]!.path)} active={!global && activeTab === TABS[2]!.path} />
          <GroupsTab active={global} />
        </div>
      </nav>
      )}
    </div>
  )
}
