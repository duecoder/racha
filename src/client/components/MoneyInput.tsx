import { LIMITS } from '../../shared/contract'
import { digitsToCents, formatBRL } from '../../shared/money'

type Props = {
  value: number
  onChange: (cents: number) => void
  id?: string
  large?: boolean
  label: string
}

export function MoneyInput({ value, onChange, id, large = false, label }: Props) {
  return (
    <input
      id={id}
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="next"
      autoComplete="off"
      className={
        large
          ? 'block min-h-16 w-full rounded-xl border border-line bg-surface px-3 text-center text-4xl font-bold tracking-tight text-ink'
          : 'field text-right'
      }
      value={formatBRL(value)}
      onChange={(event) => onChange(Math.min(digitsToCents(event.target.value), LIMITS.amountMax))}
    />
  )
}
