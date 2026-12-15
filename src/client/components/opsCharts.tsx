import { useState } from 'react'

export function timeLabel(t: number, step: number): string {
  const date = new Date(t * 1000)
  if (step >= 86400) return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  const hour = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return step >= 3 * 3600 ? `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hour.slice(0, 2)}h` : hour
}

const clock = (t: number) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const day = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })

export function Ticks({ times, step }: { times: number[]; step: number }) {
  const count = times.length
  const every = Math.max(1, Math.ceil(count / 5))
  const picked: number[] = []
  for (let index = count - 1; index >= 0; index -= every) picked.unshift(index)
  const dayScale = step >= 86400
  return (
    <div className="relative mt-1 h-8" aria-hidden="true">
      {picked.map((index, order) => {
        const t = times[index]!
        const previous = order === 0 ? null : times[picked[order - 1]!]!
        const showDay = !dayScale && (previous === null || day(previous) !== day(t))
        return (
          <span
            key={t}
            className={`absolute top-0 text-[11px] leading-tight whitespace-nowrap text-muted ${index === count - 1 ? 'text-right' : index === 0 ? 'text-left' : '-translate-x-1/2 text-center'}`}
            style={index === count - 1 ? { right: 0 } : index === 0 ? { left: 0 } : { left: `${((index + 0.5) / count) * 100}%` }}
          >
            {dayScale ? day(t) : step >= 3 * 3600 ? `${clock(t).slice(0, 2)}h` : clock(t)}
            {showDay ? <span className="block opacity-70">{day(t)}</span> : null}
          </span>
        )
      })}
    </div>
  )
}

function YAxis({ height, labels }: { height: string; labels: [string, string, string] }) {
  return (
    <div className={`relative ${height} w-11 shrink-0 text-left text-[11px] leading-none text-muted`} aria-hidden="true">
      {labels.map((label, index) => (
        <span key={index} className="absolute left-0 -translate-y-1/2" style={{ top: `${index * 50}%` }}>
          {label}
        </span>
      ))}
    </div>
  )
}

export function fullTime(t: number): string {
  return new Date(t * 1000).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

type TimeBarsProps = {
  points: { t: number; total: number; bad: number }[]
  step: number
  unit: string
  ariaLabel: string
}

export function TimeBars({ points, step, unit, ariaLabel }: TimeBarsProps) {
  const [selected, setSelected] = useState<number | null>(null)
  const max = Math.max(1, ...points.map((point) => point.total))
  const chosen = selected === null ? null : points[selected]
  return (
    <div role="group" aria-label={ariaLabel}>
      <div className="flex gap-2">
        <YAxis height="h-36" labels={[String(max), String(Math.round(max / 2)), '0']} />
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-36" aria-hidden="true">
            <div className="absolute inset-x-0 top-0 border-t border-line" />
            <div className="absolute inset-x-0 top-1/2 border-t border-line" />
            <div className="absolute inset-x-0 bottom-0 border-t border-line" />
          </div>
          <div className="relative flex h-36 items-end gap-px">
            {points.map((point, index) => {
              const height = point.total === 0 ? 0 : Math.max(3, Math.round((point.total / max) * 100))
              const bad = point.total === 0 ? 0 : Math.round((point.bad / point.total) * 100)
              return (
                <button
                  key={point.t}
                  type="button"
                  className="group flex h-full min-w-0 flex-1 items-end"
                  aria-label={`${fullTime(point.t)}: ${point.total} ${unit}${point.bad ? `, ${point.bad} com erro` : ''}`}
                  aria-pressed={selected === index}
                  onClick={() => setSelected(selected === index ? null : index)}
                >
                  <span className={`flex w-full flex-col justify-end overflow-hidden rounded-t-sm ${selected === index ? 'opacity-100' : 'opacity-80 group-hover:opacity-100'}`} style={{ height: `${height}%` }}>
                    {bad > 0 ? <span className="w-full bg-negative" style={{ height: `${Math.max(bad, 12)}%` }} /> : null}
                    <span className="w-full flex-1 bg-brand" />
                  </span>
                </button>
              )
            })}
          </div>
          <Ticks times={points.map((point) => point.t)} step={step} />
        </div>
      </div>
      <p className="mt-2 min-h-5 text-xs text-muted" aria-live="polite">
        {chosen ? (
          <>
            <span className="font-semibold text-ink">{fullTime(chosen.t)}</span> · {chosen.total} {unit}
            {chosen.bad ? <span className="text-negative"> · {chosen.bad} com erro</span> : null}
          </>
        ) : (
          'Toque numa barra para ver os detalhes.'
        )}
      </p>
    </div>
  )
}

type Line = { label: string; tone: string; values: number[] }

type LinesProps = { times: number[]; step: number; lines: Line[]; format: (value: number) => string; ariaLabel: string }

const W = 300
const H = 120

export function Lines({ times, step, lines, format, ariaLabel }: LinesProps) {
  const max = Math.max(1, ...lines.flatMap((line) => line.values))
  const x = (index: number) => ((index + 0.5) / Math.max(1, times.length)) * W
  const y = (value: number) => H - (value / max) * H
  return (
    <div>
      <div className="flex gap-2">
        <YAxis height="h-30" labels={[format(max), format(max / 2), '0']} />
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-30 min-w-0 flex-1 overflow-visible" role="img" aria-label={ariaLabel}>
          {[0, H / 2, H].map((line) => (
            <line key={line} x1="0" y1={line} x2={W} y2={line} className="stroke-line" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
          {lines.map((line) => (
            <path
              key={line.label}
              d={line.values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join(' ')}
              className={line.tone}
              fill="none"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
      <div className="pl-13">
        <Ticks times={times} step={step} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {lines.map((line) => (
          <span key={line.label} className="inline-flex items-center gap-1.5">
            <span className={`inline-block h-0.5 w-4 rounded ${line.tone.replace('stroke-', 'bg-')}`} aria-hidden="true" />
            {line.label}
          </span>
        ))}
      </p>
    </div>
  )
}

type SplitProps = { parts: { label: string; value: number; tone: string }[] }

export function SplitBar({ parts }: SplitProps) {
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  return (
    <div className="space-y-3">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-raised" role="img" aria-label={parts.map((part) => `${part.label}: ${part.value}`).join(', ')}>
        {parts.map((part) => (part.value > 0 ? <span key={part.label} className={part.tone} style={{ width: `${(part.value / total) * 100}%` }} /> : null))}
      </div>
      <ul className="grid grid-cols-2 gap-2 text-sm">
        {parts.map((part) => (
          <li key={part.label} className="flex items-center gap-2">
            <span className={`size-2.5 rounded-full ${part.tone}`} aria-hidden="true" />
            <span className="text-muted">{part.label}</span>
            <span className="ml-auto font-semibold">{part.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
