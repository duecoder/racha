import { RefreshCw } from 'lucide-react'
import { PULL_THRESHOLD } from './usePullToRefresh'

type Props = { pull: number; busy: boolean }

export function RefreshIndicator({ pull, busy }: Props) {
  const visible = busy || pull > 0
  const offset = busy ? 56 : pull
  const progress = Math.min(pull / PULL_THRESHOLD, 1)
  const ready = pull >= PULL_THRESHOLD
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-30 flex justify-center pt-[env(safe-area-inset-top)]"
      aria-hidden={!visible}
    >
      <div
        className={`refresh-bubble mt-2 flex size-10 items-center justify-center rounded-full bg-raised shadow-float ring-1 ring-line ${
          ready || busy ? 'text-brand' : 'text-muted'
        }`}
        style={{
          transform: `translateY(${Math.max(offset - 40, -48)}px) scale(${busy ? 1 : 0.6 + progress * 0.4})`,
          opacity: busy ? 1 : progress,
          transition: pull > 0 ? 'none' : 'transform 220ms ease-out, opacity 180ms ease-out',
        }}
        role={busy ? 'status' : undefined}
        aria-label={busy ? 'Atualizando' : undefined}
      >
        <RefreshCw
          size={20}
          className={busy ? 'animate-spin' : ''}
          style={busy ? undefined : { transform: `rotate(${progress * 270}deg)` }}
        />
      </div>
    </div>
  )
}
