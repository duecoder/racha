import type { ReactNode } from 'react'

export function IconBadge({ children }: { children: ReactNode }) {
  return <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand ring-1 ring-brand/30">{children}</span>
}
