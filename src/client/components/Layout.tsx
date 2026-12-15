import { Check, ChevronsUpDown, Download, Home, LayoutGrid, ListChecks, MoreVertical, Plus, RefreshCw, Settings, Share2, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useExport, useInvite } from '../actions'
import { groupPath, inGroup, navigate, openGlobalSheet, openSheet } from '../router'
import { useApp } from '../store'
import { Avatar } from './Avatar'
import { Logo } from './Logo'
import { OnlineBubbles } from './OnlineBubbles'
import { RefreshIndicator } from './RefreshIndicator'
import { ListSkeleton, SummarySkeleton } from './Skeleton'
import { usePullToRefresh } from './usePullToRefresh'
import { Wordmark } from './Wordmark'

const TABS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: '/', label: 'Resumo', icon: Home },
  { path: '/atividade', label: 'Atividade', icon: ListChecks },
  { path: '/pessoas', label: 'Pessoas', icon: Users },
]

type Tab = (typeof TABS)[number]

function TabLink({ tab, active }: { tab: Tab; active: boolean }) {
  const Icon = tab.icon
  return (
    <a
      href={`#${inGroup(tab.path)}`}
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

function Menu() {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const { account, state, groups, groupId } = useApp()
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
        className="icon-btn hover:bg-ink/6"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical size={22} />
      </button>
      {open ? (
        <div role="menu" className="card absolute right-0 z-30 mt-1 w-64 p-1.5 text-ink shadow-xl">
          <p className="px-3 pt-1.5 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">Grupos</p>
          <div className="max-h-52 overflow-y-auto">
            {(groups ?? []).map((group) => (
              <button
                key={group.id}
                type="button"
                role="menuitemradio"
                aria-checked={group.id === groupId}
                className={item}
                onClick={() => {
                  setOpen(false)
                  navigate(groupPath(group.id))
                }}
              >
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                {group.id === groupId ? <Check size={16} className="shrink-0 text-brand" /> : null}
              </button>
            ))}
          </div>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false)
              openGlobalSheet('/novo')
            }}
          >
            <Plus size={18} /> Criar grupo
          </button>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false)
              navigate('/')
            }}
          >
            <LayoutGrid size={18} /> Todos os grupos
          </button>
          <div className="my-1.5 h-px bg-line" role="separator" />
          {account ? (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false)
                openSheet('/perfil')
              }}
            >
              <Avatar name={account.name} src={account.avatar} size={28} /> Meu perfil
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false)
              openSheet('/config')
            }}
          >
            <Settings size={18} /> Gerenciar grupo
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
            <Download size={18} /> Baixar dados (JSON)
          </button>
        </div>
      ) : null}
    </div>
  )
}

type Props = {
  activeTab: string
  children: ReactNode
}

export function Layout({ activeTab, children }: Props) {
  const { state, meId, account, refresh } = useApp()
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
  const archived = state?.archived === true

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col bg-surface p-4 lg:flex">
        <div className="mb-6 flex items-center gap-3 px-2 text-ink">
          <Logo size={44} />
          <Wordmark height={20} />
        </div>
        <button
          type="button"
          className="mb-4 flex min-h-12 w-full items-center gap-2 rounded-full bg-raised px-4 text-left text-[15px] font-semibold hover:bg-overlay"
          onClick={() => navigate('/')}
          aria-label="Trocar de grupo"
        >
          <span className="min-w-0 flex-1 truncate">{state?.groupName ?? 'Racha'}</span>
          <ChevronsUpDown size={16} className="shrink-0 text-muted" />
        </button>
        {archived ? null : (
          <button type="button" className="btn-primary mb-4 w-full" onClick={() => openSheet('/despesa')}>
            <Plus size={18} /> Nova despesa
          </button>
        )}
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {TABS.map(({ path, label, icon: Icon }) => {
            const active = activeTab === path
            return (
              <a
                key={path}
                href={`#${inGroup(path)}`}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-[15px] font-semibold ${
                  active ? 'bg-brand/12 text-brand' : 'text-muted hover:bg-ink/6 hover:text-ink'
                }`}
              >
                <Icon size={20} /> {label}
              </a>
            )
          })}
        </nav>
        {account ? (
          <button
            type="button"
            className="mt-auto flex min-h-11 w-full items-center gap-3 rounded-full px-2 text-left hover:bg-ink/6"
            onClick={() => openSheet('/perfil')}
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
            <h1 className="sr-only">{state?.groupName ?? 'Racha'}</h1>
            <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-ink lg:hidden">
              <Logo size={32} />
              <Wordmark height={18} />
            </div>
            <p className="hidden min-w-0 flex-1 truncate text-2xl font-bold lg:block">{state?.groupName ?? 'Racha'}</p>
            <OnlineBubbles />
            <button
              type="button"
              className="icon-btn hover:bg-ink/6"
              onClick={runRefresh}
              aria-label="Atualizar"
              aria-busy={busy}
            >
              <RefreshCw size={20} className={busy ? 'animate-spin text-brand' : ''} />
            </button>
            <button
              type="button"
              className="hidden min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-brand/12 px-3 text-[15px] font-semibold text-brand hover:bg-brand/20 lg:inline-flex"
              onClick={invite}
              aria-label="Convidar"
            >
              <Share2 size={18} /> <span>Convidar</span>
            </button>
            <Menu />
          </div>
        </header>

        <main className="mx-auto max-w-[640px] px-4 pt-4 pb-36 md:pt-6 lg:max-w-[1100px] lg:px-8 lg:pb-12">
          <button
            type="button"
            className="mb-4 flex min-h-12 w-full items-center gap-3 rounded-full bg-raised px-5 text-left text-[15px] font-semibold hover:bg-overlay lg:hidden"
            onClick={() => navigate('/')}
            aria-label="Trocar de grupo"
          >
            <Users size={18} className="shrink-0 text-brand" />
            <span className="min-w-0 flex-1 truncate">{state?.groupName ?? 'Racha'}</span>
            <ChevronsUpDown size={16} className="shrink-0 text-muted" />
          </button>
          {busy ? activeTab === '/' ? <SummarySkeleton /> : <ListSkeleton /> : null}
          <div className={busy ? 'hidden' : undefined}>{children}</div>
        </main>
      </div>

      <nav
        aria-label="Principal"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] lg:hidden"
      >
        <div className="floating-bar pointer-events-auto mx-auto flex w-fit items-center gap-3 rounded-full bg-raised/92 p-2 ring-1 ring-white/10 backdrop-blur-xl">
          {TABS.slice(0, 2).map((tab) => (
            <TabLink key={tab.path} tab={tab} active={activeTab === tab.path} />
          ))}
          <div className="flex size-[52px] items-center justify-center">
            {archived ? null : (
              <button
                type="button"
                aria-label="Nova despesa"
                className="inline-flex size-[52px] items-center justify-center rounded-full bg-brand text-on-brand shadow-glow hover:bg-brand-dark"
                onClick={() => openSheet('/despesa')}
              >
                <Plus size={26} strokeWidth={2.6} />
              </button>
            )}
          </div>
          <TabLink tab={TABS[2]!} active={activeTab === TABS[2]!.path} />
        </div>
      </nav>
    </div>
  )
}
