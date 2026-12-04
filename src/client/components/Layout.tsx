import { Download, Home, ListChecks, LogOut, MoreVertical, Plus, RefreshCw, Share2, UserRound, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useExport, useInvite } from '../actions'
import { openSheet } from '../router'
import { useApp } from '../store'
import { Avatar } from './Avatar'

const TABS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: '/', label: 'Resumo', icon: Home },
  { path: '/atividade', label: 'Atividade', icon: ListChecks },
  { path: '/pessoas', label: 'Pessoas', icon: Users },
]

function Menu({ onChangeMe }: { onChangeMe: () => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const exportData = useExport()
  const { logout } = useApp()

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

  const item = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] text-ink hover:bg-ink/5'

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="icon-btn hover:bg-white/15 lg:hover:bg-ink/5"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreVertical size={22} />
      </button>
      {open ? (
        <div role="menu" className="card absolute right-0 z-30 mt-1 w-64 p-1.5 text-ink shadow-xl">
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setOpen(false)
              onChangeMe()
            }}
          >
            <UserRound size={18} /> Trocar quem sou eu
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
          <button
            type="button"
            role="menuitem"
            className={`${item} text-negative`}
            onClick={() => {
              setOpen(false)
              logout()
            }}
          >
            <LogOut size={18} /> Sair
          </button>
        </div>
      ) : null}
    </div>
  )
}

type Props = {
  activeTab: string
  children: ReactNode
  onChangeMe: () => void
}

export function Layout({ activeTab, children, onChangeMe }: Props) {
  const { state, meId, refresh, refreshing } = useApp()
  const invite = useInvite()
  const me = state?.members.find((member) => member.id === meId)

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-line bg-surface p-4 lg:flex">
        <div className="mb-6 flex items-center gap-2 px-2 text-xl font-bold text-brand">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-brand text-white">R</span>
          Racha
        </div>
        <button type="button" className="btn-primary mb-4 w-full" onClick={() => openSheet('/despesa')}>
          <Plus size={18} /> Nova despesa
        </button>
        <nav aria-label="Principal" className="flex flex-col gap-1">
          {TABS.map(({ path, label, icon: Icon }) => {
            const active = activeTab === path
            return (
              <a
                key={path}
                href={`#${path}`}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors ${
                  active ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-ink/5 hover:text-ink'
                }`}
              >
                <Icon size={20} /> {label}
              </a>
            )
          })}
        </nav>
        {me ? (
          <button
            type="button"
            className="mt-auto flex min-h-11 items-center gap-3 rounded-xl px-2 text-left hover:bg-ink/5"
            onClick={onChangeMe}
          >
            <Avatar name={me.name} size={32} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{me.name}</span>
              <span className="block text-xs text-muted">Trocar quem sou eu</span>
            </span>
          </button>
        ) : null}
      </aside>

      <header className="bg-brand pt-[env(safe-area-inset-top)] text-white lg:bg-transparent lg:pt-0 lg:text-ink">
        <div className="mx-auto flex max-w-[1100px] items-center gap-2 px-4 py-2 lg:px-8 lg:py-5">
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold lg:text-2xl lg:font-bold">
            {state?.groupName ?? 'Racha'}
          </h1>
          <button
            type="button"
            className="icon-btn hover:bg-white/15 lg:hover:bg-ink/5"
            onClick={() => void refresh()}
            aria-label="Atualizar"
          >
            <RefreshCw size={20} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-white/15 px-3 text-[15px] font-semibold transition-colors hover:bg-white/25 lg:bg-brand-soft lg:text-brand lg:hover:bg-[#e2ddff]"
            onClick={() => void invite()}
            aria-label="Convidar"
          >
            <Share2 size={18} /> <span className="hidden sm:inline">Convidar</span>
          </button>
          <Menu onChangeMe={onChangeMe} />
        </div>
      </header>

      <main className="mx-auto max-w-[640px] px-4 pt-4 pb-32 md:pt-6 lg:max-w-[1100px] lg:px-8 lg:pb-12">{children}</main>

      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto grid max-w-[640px] grid-cols-3">
          {TABS.map(({ path, label, icon: Icon }) => {
            const active = activeTab === path
            return (
              <a
                key={path}
                href={`#${path}`}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                  active ? 'text-brand' : 'text-muted'
                }`}
              >
                <Icon size={22} />
                {label}
              </a>
            )
          })}
        </div>
      </nav>

      <button
        type="button"
        className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+72px)] z-20 inline-flex min-h-14 items-center gap-2 rounded-full bg-brand px-5 font-semibold text-white shadow-lg transition-colors hover:bg-brand-dark lg:hidden"
        onClick={() => openSheet('/despesa')}
      >
        <Plus size={22} /> Despesa
      </button>
    </div>
  )
}
