import { ArrowRightLeft, Paperclip, Receipt } from 'lucide-react'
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
    detail = `${subject(entry.paidBy, meId, names)} pagou ${formatBRL(entry.amount)}${entry.items ? ` · ${entry.items.length} ${entry.items.length === 1 ? 'item' : 'itens'}` : ''}`
  } else {
    title = 'Acerto'
    const to = entry.to === meId ? 'você' : names(entry.to)
    detail = `${subject(entry.from, meId, names)} pagou para ${to}`
  }

  let value = ''
  let caption = 'não envolvido'
  let tone = 'text-muted'
  if (impact.kind === 'lent') {
    value = `+${formatBRL(impact.amount)}`
    caption = isPayment ? 'você enviou' : 'você emprestou'
    tone = 'text-positive'
  } else if (impact.kind === 'borrowed') {
    value = `${isPayment ? '+' : '−'}${formatBRL(impact.amount)}`
    caption = isPayment ? 'você recebeu' : 'você deve'
    tone = isPayment ? 'text-positive' : 'text-negative'
  }

  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      className="flex min-h-[72px] w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-ink/4"
    >
      <span
        className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full ${
          isPayment ? 'bg-positive/12 text-positive' : 'bg-raised text-brand'
        }`}
      >
        {isPayment ? <ArrowRightLeft size={20} /> : <Receipt size={20} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[15px] font-semibold">
          <span className="truncate">{title}</span>
          {entry.kind === 'expense' && entry.hasReceipt ? <Paperclip size={14} className="shrink-0 text-muted" aria-label="Com nota anexada" /> : null}
        </span>
        <span className="line-clamp-2 text-[13px] text-muted">
          {detail} · {dayLabel(entry.date)}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className={`block text-[15px] font-semibold ${tone}`}>{value}</span>
        <span className="block text-xs text-muted">{caption}</span>
      </span>
    </button>
  )
}
