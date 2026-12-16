import { Archive, Check, ChevronsUpDown, Plus, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { groupPath, isTab, navigate, openGlobalSheet, parseGroupRoute, useRoute } from '../router'
import { useApp } from '../store'
import { Avatar } from './Avatar'
import { IconBadge } from './IconBadge'
import { Popover } from './Popover'

type Props = {
  className?: string
}

export function GroupSwitcher({ className = '' }: Props) {
  const { groups, groupId, state } = useApp()
  const route = useRoute()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const current = groups?.find((group) => group.id === groupId)
  const label = current?.name ?? state?.groupName ?? 'Racha'
  const photo = state?.groupAvatar ?? current?.avatar

  const choose = (id: string) => {
    setOpen(false)
    if (id === groupId) return
    const inner = parseGroupRoute(route.path)?.inner ?? '/'
    navigate(groupPath(id, isTab(inner) || inner === '/painel' ? inner : '/'))
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`flex min-h-12 w-full items-center gap-3 rounded-full bg-raised px-5 text-left text-[15px] font-semibold hover:bg-overlay ${className}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Trocar de grupo: ${label}`}
        onClick={() => setOpen((value) => !value)}
      >
        {photo ? (
          <span className="inline-flex shrink-0 rounded-full ring-1 ring-brand/30">
            <Avatar name={label} src={photo} size={28} />
          </span>
        ) : (
          <IconBadge>
            <Users size={16} />
          </IconBadge>
        )}
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="truncate">{label}</span>
          {current?.archived ? <Archive size={15} className="shrink-0 text-muted" aria-label="Arquivado" /> : null}
        </span>
        <ChevronsUpDown size={16} className="shrink-0 text-muted" />
      </button>
      <Popover anchorRef={triggerRef} open={open} onClose={() => setOpen(false)} label="Grupos" minWidth={240}>
        <div role="listbox" aria-label="Grupos">
          {(groups ?? []).map((group) => (
            <div
              key={group.id}
              role="option"
              aria-selected={group.id === groupId}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 hover:bg-ink/10"
              onClick={() => choose(group.id)}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className={`inline-flex shrink-0 ${group.archived ? 'opacity-45 grayscale' : ''}`}>
                  {group.avatar ? (
                    <span className="inline-flex shrink-0 rounded-full ring-1 ring-brand/30">
                      <Avatar name={group.name} src={group.avatar} size={28} />
                    </span>
                  ) : (
                    <IconBadge>
                      <Users size={16} />
                    </IconBadge>
                  )}
                </span>
                <span className={`flex min-w-0 items-center gap-1.5 ${group.archived ? 'text-muted' : ''}`}>
                  <span className="truncate">{group.name}</span>
                  {group.archived ? <Archive size={14} className="shrink-0" aria-label="Arquivado" /> : null}
                </span>
              </span>
              {group.id === groupId ? <Check size={18} className="shrink-0 text-brand-text" /> : null}
            </div>
          ))}
        </div>
        <div className="mt-1 border-t border-line pt-1">
          <button
            type="button"
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-brand-text hover:bg-ink/10"
            onClick={() => {
              setOpen(false)
              openGlobalSheet('/novo')
            }}
          >
            <Plus size={18} /> Criar grupo
          </button>
        </div>
      </Popover>
    </>
  )
}
