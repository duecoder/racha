import { useState } from 'react'
import { avatarColors, initials } from '../format'

type Props = { name: string; size?: number; src?: string | null; online?: boolean }

export function Avatar({ name, size = 40, src, online = false }: Props) {
  const [broken, setBroken] = useState<string | null>(null)
  const { background, color } = avatarColors(name)
  const dot = Math.min(24, Math.max(8, Math.round(size * 0.28)))
  const inset = Math.max(0, Math.round(size * 0.146 - dot / 2))
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className="inline-flex size-full items-center justify-center overflow-hidden rounded-full font-semibold select-none"
        style={{ background, color, fontSize: size * 0.38 }}
      >
        {src && src !== broken ? <img src={src} alt="" onError={() => setBroken(src)} className="size-full object-cover" draggable={false} /> : initials(name)}
      </span>
      {online ? (
        <span
          className="absolute rounded-full bg-positive ring-2 ring-(--avatar-ring,var(--color-surface))"
          style={{ width: dot, height: dot, right: inset, bottom: inset }}
        />
      ) : null}
    </span>
  )
}
