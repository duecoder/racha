import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { todayIso } from '../format'
import { Popover } from './Popover'

type Props = {
  id: string
  value: string
  onChange: (value: string) => void
  label: string
}

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const longFormatter = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' })

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`
}

function parse(value: string): { year: number; month: number; day: number } {
  const [year = 0, month = 1, day = 1] = value.split('-').map(Number)
  return { year, month: month - 1, day }
}

function display(value: string): string {
  const { year, month, day } = parse(value)
  return `${pad(day)}/${pad(month + 1)}/${year}`
}

export function DatePicker({ id, value, onChange, label }: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const initial = parse(value)
  const [view, setView] = useState({ year: initial.year, month: initial.month })

  const close = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  const openCalendar = () => {
    const current = parse(value)
    setView({ year: current.year, month: current.month })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      const target =
        gridRef.current?.querySelector<HTMLElement>('[data-selected="true"]') ?? gridRef.current?.querySelector<HTMLElement>('button[data-day]')
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  const shift = (delta: number) => {
    setView((current) => {
      const date = new Date(Date.UTC(current.year, current.month + delta, 1))
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() }
    })
  }

  const first = new Date(Date.UTC(view.year, view.month, 1))
  const leading = first.getUTCDay()
  const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate()
  const cells: (number | null)[] = [...Array<null>(leading).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)]
  const today = todayIso()

  const pick = (day: number) => {
    onChange(toIso(view.year, view.month, day))
    close()
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="field flex items-center justify-between gap-2 text-left"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${display(value)}`}
        onClick={() => (open ? close() : openCalendar())}
      >
        <span className="min-w-0 flex-1 truncate">{display(value)}</span>
        <CalendarDays size={18} className="shrink-0 text-muted" />
      </button>
      <Popover anchorRef={triggerRef} open={open} onClose={close} minWidth={300} label={label}>
        <div className="p-1.5">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className="icon-btn hover:bg-ink/5" aria-label="Mês anterior" onClick={() => shift(-1)}>
              <ChevronLeft size={20} />
            </button>
            <span className="font-semibold first-letter:uppercase" aria-live="polite">
              {monthFormatter.format(first)}
            </span>
            <button type="button" className="icon-btn hover:bg-ink/5" aria-label="Próximo mês" onClick={() => shift(1)}>
              <ChevronRight size={20} />
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-xs text-muted" aria-hidden="true">
            {WEEKDAYS.map((weekday, index) => (
              <span key={index} className="py-1">
                {weekday}
              </span>
            ))}
          </div>
          <div ref={gridRef} className="grid grid-cols-7 gap-y-1">
            {cells.map((day, index) => {
              if (day === null) return <span key={`blank-${index}`} />
              const iso = toIso(view.year, view.month, day)
              const selected = iso === value
              const isToday = iso === today
              return (
                <button
                  key={iso}
                  type="button"
                  data-day={day}
                  data-selected={selected}
                  aria-label={longFormatter.format(new Date(`${iso}T00:00:00Z`))}
                  aria-pressed={selected}
                  className={`mx-auto inline-flex size-10 items-center justify-center rounded-full text-[15px] ${
                    selected
                      ? 'bg-brand font-semibold text-on-brand'
                      : isToday
                        ? 'border border-brand-text text-brand-text hover:bg-ink/10'
                        : 'hover:bg-ink/10'
                  }`}
                  onClick={() => pick(day)}
                >
                  {day}
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex justify-between border-t border-line pt-2">
            <button type="button" className="btn-ghost min-h-10 text-brand-text" onClick={() => { onChange(today); close() }}>
              Hoje
            </button>
            <button type="button" className="btn-ghost min-h-10 text-muted" onClick={close}>
              Fechar
            </button>
          </div>
        </div>
      </Popover>
    </>
  )
}
