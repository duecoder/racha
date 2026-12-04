import { ArrowRightLeft, Receipt } from 'lucide-react'
import type { Entry } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { entryImpact } from '../../shared/settle'
import { dayLabel } from '../format'
import { subject } from '../names'
import type { Names } from '../names'

type Props = { entry: Entry; names: Names; meId: string | null; onOpen: (entry: Entry) => void }

export function ActivityItem({ entry, names, meId, onOpen }: Props) {
  const impact = entryImpact(entry, meId ?? '')
  const isPayment = entry.kind === 'payment'

  let title: string
  let detail: string
  if (entry.kind === 'expense') {
    title = entry.description
    const who = subject(entry.paidBy, meId, names)
    detail = `${who} pagou ${formatBRL(entry.amount)}`
  } else {
    title = 'Acerto'
    const from = subject(entry.from, meId, names)
    const to = entry.to === meId ? 'você' : names(entry.to)
    detail = `${from} pagou ${formatBRL(entry.amount)} para ${to}`
  }

  let impactText = 'não envolvido'
  let impactClass = 'text-muted'
  if (impact.kind === 'lent') {
    impactText = isPayment ? `você enviou ${formatBRL(impact.amount)}` : `você emprestou ${formatBRL(impact.amount)}`
    impactClass = 'text-positive'
  } else if (impact.kind === 'borrowed') {
    impactText = isPayment ? `você recebeu ${formatBRL(impact.amount)}` : `você deve ${formatBRL(impact.amount)}`
    impactClass = isPayment ? 'text-positive' : 'text-negative'
  }

  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-ink/[0.03]"
    >
      <span
        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${
          isPayment ? 'bg-positive/12 text-positive' : 'bg-brand-soft text-brand'
        }`}
      >
        {isPayment ? <ArrowRightLeft size={20} /> : <Receipt size={20} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="line-clamp-2 text-sm text-muted">
          {detail} · {dayLabel(entry.date)}
        </span>
      </span>
      <span className={`max-w-[34%] shrink-0 text-right text-sm font-medium ${impactClass}`}>{impactText}</span>
    </button>
  )
}
