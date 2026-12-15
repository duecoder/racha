import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { openGlobalSheet, openSheet } from '../router'
import { useApp } from '../store'
import { Avatar } from './Avatar'
import { Popover } from './Popover'

const MAX_OTHERS = 2
const ME_SIZE = 40
const OTHER_SIZE = 32

type Person = { id: string; name: string; avatar?: string | null }

export function OnlineBubbles({ global = false }: { global?: boolean }) {
  const { state, online, meId, account } = useApp()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  if (!account) return null

  const mine = state?.members.find((member) => member.id === meId)
  const me: Person = { id: meId ?? 'me', name: mine?.name ?? account.name, avatar: account.avatar ?? mine?.avatar }
  const others: Person[] = global ? [] : (state?.members ?? []).filter((member) => member.id !== meId && online.includes(member.id))
  const visible = others.slice(0, MAX_OTHERS)
  const extra = others.length - visible.length
  const label = others.length === 0 ? 'Menu da conta' : `Menu da conta. Online agora: você, ${others.map((member) => member.name).join(', ')}`

  const profile = () => {
    setOpen(false)
    if (global || !state) openGlobalSheet('/perfil')
    else openSheet('/perfil')
  }

  const person = (id: string) => {
    setOpen(false)
    openSheet(`/pessoa/${encodeURIComponent(id)}`)
  }

  const ring = { '--avatar-ring': 'var(--color-bg)' } as CSSProperties
  const row = 'flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] text-ink hover:bg-ink/10'

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="flex shrink-0 items-center rounded-full"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((value) => !value)}
      >
        {extra > 0 ? (
          <span className="relative inline-flex items-center justify-center rounded-full bg-raised pr-2.5 text-xs font-semibold text-muted ring-2 ring-bg" style={{ width: OTHER_SIZE, height: OTHER_SIZE, zIndex: 1 }}>
            +{extra}
          </span>
        ) : null}
        {[...visible].reverse().map((member, index) => (
          <span key={member.id} className={`relative rounded-full ring-2 ring-bg ${index === 0 && extra === 0 ? '' : '-ml-2.5'}`} style={{ ...ring, zIndex: 2 + index }}>
            <Avatar name={member.name} src={member.avatar} size={OTHER_SIZE} />
          </span>
        ))}
        <span className={`relative rounded-full ring-2 ring-bg ${visible.length > 0 || extra > 0 ? '-ml-2.5' : ''}`} style={{ ...ring, zIndex: 10 }}>
          <Avatar name={me.name} src={me.avatar} size={ME_SIZE} online />
        </span>
      </button>
      <Popover anchorRef={triggerRef} open={open} onClose={() => setOpen(false)} label="Conta e pessoas online" minWidth={260} maxHeightCap={320}>
        <div role="menu">
          <button type="button" role="menuitem" className={row} onClick={profile}>
            <Avatar name={me.name} src={me.avatar} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">Meu perfil</span>
              <span className="block truncate text-xs text-muted">{me.name}</span>
            </span>
          </button>
          {others.length > 0 ? (
            <div className="mt-1 border-t border-line pt-1">
              <p className="px-3 pt-1.5 pb-1 text-xs font-semibold text-muted">Online agora · {others.length}</p>
              {others.map((member) => (
                <button key={member.id} type="button" role="menuitem" className={row} onClick={() => person(member.id)}>
                  <Avatar name={member.name} src={member.avatar} size={32} online />
                  <span className="min-w-0 flex-1 truncate">{member.name}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </Popover>
    </>
  )
}
