import { Ban, CircleCheck, CircleDashed, Circle, PackageCheck } from 'lucide-react'
import type { ShoppingEvent } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { SHOPPING_STATUS_LABELS, eventPhase } from '../../shared/shopping'
import type { EventPhase, Progress, ShoppingStatus, Spending } from '../../shared/shopping'
import { dayLabel, todayIso } from '../format'

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const done = percent >= 100
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 w-full overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full ${done ? 'bg-positive' : 'bg-brand'}`} style={{ width: `${Math.max(percent, percent > 0 ? 4 : 0)}%` }} />
    </div>
  )
}

const STATUS_STYLE: Record<ShoppingStatus, string> = {
  pending: 'bg-brand/14 text-brand',
  partial: 'text-brand ring-1 ring-brand/60',
  purchased: 'bg-positive/14 text-positive',
  already_have: 'bg-ink/8 text-muted',
  cancelled: 'bg-ink/6 text-muted line-through',
}

export function StatusPill({ status }: { status: ShoppingStatus }) {
  return <span className={`pill shrink-0 ${STATUS_STYLE[status]}`}>{SHOPPING_STATUS_LABELS[status]}</span>
}

export function StatusMark({ status, size = 28 }: { status: ShoppingStatus; size?: number }) {
  if (status === 'purchased') return <CircleCheck size={size} className="text-positive" aria-hidden="true" />
  if (status === 'partial') return <CircleDashed size={size} className="text-brand" aria-hidden="true" />
  if (status === 'already_have') return <PackageCheck size={size} className="text-muted" aria-hidden="true" />
  if (status === 'cancelled') return <Ban size={size} className="text-muted" aria-hidden="true" />
  return <Circle size={size} className="text-muted" aria-hidden="true" />
}

const PHASE_LABEL: Record<EventPhase, string | null> = { upcoming: 'Próximo', ongoing: 'Em andamento', finished: 'Finalizado', undated: null }

export function PhasePill({ event }: { event: ShoppingEvent }) {
  if (event.archived) return <span className="pill shrink-0 bg-ink/8 text-muted">Arquivado</span>
  const label = PHASE_LABEL[eventPhase(event, todayIso())]
  if (!label) return null
  const ongoing = label === 'Em andamento'
  return <span className={`pill shrink-0 ${ongoing ? 'bg-positive/14 text-positive' : 'bg-ink/8 text-muted'}`}>{label}</span>
}

export function period(event: { startDate?: string; endDate?: string }): string | null {
  if (!event.startDate) return null
  if (!event.endDate || event.endDate === event.startDate) return dayLabel(event.startDate)
  const sameYear = event.startDate.slice(0, 4) === event.endDate.slice(0, 4)
  return sameYear ? `${dayLabel(event.startDate)} – ${dayLabel(event.endDate)}` : `${dayLabel(event.startDate)} ${event.startDate.slice(0, 4)} – ${dayLabel(event.endDate)} ${event.endDate.slice(0, 4)}`
}

export function progressText(progress: Progress): string {
  if (progress.total === 0) return progress.optionalTotal > 0 ? 'Só itens opcionais' : 'Nenhum item ainda'
  return `${progress.done} de ${progress.total} ${progress.total === 1 ? 'item' : 'itens'}`
}

export function spendingText(spending: Spending): string {
  return spending.spent > 0 ? formatBRL(spending.spent) : spending.purchases > 0 ? 'Sem preço' : 'R$ 0,00'
}

export function UnpricedNote({ spending }: { spending: Spending }) {
  if (spending.unpriced === 0) return null
  return (
    <span className="pill bg-brand/14 text-brand">
      {spending.unpriced} {spending.unpriced === 1 ? 'compra sem preço' : 'compras sem preço'}
    </span>
  )
}
