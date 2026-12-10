import type { CSSProperties } from 'react'
import { Avatar } from './Avatar'
import { useApp } from '../store'

const MAX_VISIBLE = 2

export function OnlineBubbles() {
  const { state, online, meId } = useApp()
  if (!state) return null
  const people = state.members
    .filter((member) => online.includes(member.id))
    .sort((a, b) => Number(b.id === meId) - Number(a.id === meId))
  if (people.length === 0) return null

  const visible = people.slice(0, MAX_VISIBLE)
  const extra = people.length - visible.length
  const label = `Online agora: ${people.map((member) => (member.id === meId ? 'você' : member.name)).join(', ')}`

  return (
    <div className="flex shrink-0 items-center -space-x-1 pr-1" role="img" aria-label={label} title={label}>
      {visible.map((member, index) => (
        <span
          key={member.id}
          className="relative rounded-full ring-2 ring-bg"
          style={{ zIndex: visible.length - index, '--avatar-ring': 'var(--color-bg)' } as CSSProperties}
        >
          <Avatar name={member.name} src={member.avatar} size={28} online />
        </span>
      ))}
      {extra > 0 ? (
        <span className="inline-flex size-7 items-center justify-center rounded-full bg-raised text-[11px] font-semibold text-muted ring-2 ring-bg">
          +{extra}
        </span>
      ) : null}
    </div>
  )
}
