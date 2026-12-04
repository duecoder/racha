import { avatarColors, initials } from '../format'

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const { background, color } = avatarColors(name)
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none"
      style={{ background, color, width: size, height: size, fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  )
}
