import { shortDate } from '../../shared/stats'

export type Bar = { key: string; label: string; value: number }

type BarChartProps = {
  bars: Bar[]
  format: (value: number) => string
  axis: (value: number) => string
  selected: string | null
  onSelect: (key: string) => void
  ariaLabel: string
}

export function BarChart({ bars, format, axis, selected, onSelect, ariaLabel }: BarChartProps) {
  const max = Math.max(1, ...bars.map((bar) => bar.value))
  const step = Math.max(1, Math.ceil(bars.length / 7))
  return (
    <div role="group" aria-label={ariaLabel}>
      <div className="flex gap-2">
        <div className="flex h-44 w-12 shrink-0 flex-col justify-between pb-0 text-right text-[11px] text-muted" aria-hidden="true">
          <span>{axis(max)}</span>
          <span>{axis(Math.round(max / 2))}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative" style={{ minWidth: bars.length > 12 ? bars.length * 30 : undefined }}>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-44" aria-hidden="true">
              <div className="absolute inset-x-0 top-0 border-t border-line" />
              <div className="absolute inset-x-0 top-1/2 border-t border-line" />
              <div className="absolute inset-x-0 bottom-0 border-t border-line" />
            </div>
            <div className="relative flex h-44 items-end gap-1">
              {bars.map((bar) => {
                const height = bar.value === 0 ? 0 : Math.max(3, Math.round((bar.value / max) * 100))
                const active = selected === bar.key
                return (
                  <button
                    key={bar.key}
                    type="button"
                    className="group flex h-full min-w-0 flex-1 items-end justify-center"
                    aria-label={`${bar.label}: ${format(bar.value)}`}
                    aria-pressed={active}
                    onClick={() => onSelect(bar.key)}
                  >
                    <span
                      className={`w-full max-w-9 rounded-t-md transition-colors ${active ? 'bg-brand' : 'bg-brand/55 group-hover:bg-brand/80'}`}
                      style={{ height: `${height}%` }}
                    />
                  </button>
                )
              })}
            </div>
            <div className="mt-1 flex gap-1" aria-hidden="true">
              {bars.map((bar, index) => (
                <span key={bar.key} className="min-w-0 flex-1 text-center text-[11px] text-muted">
                  {index % step === 0 ? bar.label : ''}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type LineChartProps = {
  points: { date: string; value: number }[]
  format: (value: number) => string
  axis: (value: number) => string
  ariaLabel: string
}

const W = 300
const H = 140

export function LineChart({ points, format, axis, ariaLabel }: LineChartProps) {
  const max = Math.max(1, ...points.map((point) => point.value))
  const last = points[points.length - 1]
  const x = (index: number) => (points.length <= 1 ? W / 2 : (index / (points.length - 1)) * W)
  const y = (value: number) => H - (value / max) * H
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(' ')
  const area = `${path} L${x(points.length - 1).toFixed(1)} ${H} L${x(0).toFixed(1)} ${H} Z`
  const pace = last ? `M0 ${H} L${W} ${y(last.value).toFixed(1)}` : ''
  return (
    <div>
      <div className="flex gap-2">
        <div className="flex h-36 w-12 shrink-0 flex-col justify-between text-right text-[11px] text-muted" aria-hidden="true">
          <span>{axis(max)}</span>
          <span>{axis(Math.round(max / 2))}</span>
          <span>0</span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-36 min-w-0 flex-1 overflow-visible" role="img" aria-label={ariaLabel}>
          <line x1="0" y1="0" x2={W} y2="0" className="stroke-line" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="stroke-line" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1={H} x2={W} y2={H} className="stroke-line" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d={pace} className="stroke-muted" fill="none" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          <path d={area} className="fill-brand/15" />
          <path d={path} className="stroke-brand" fill="none" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="mt-1 flex justify-between pl-14 text-[11px] text-muted" aria-hidden="true">
        <span>{points[0] ? shortDate(points[0].date) : ''}</span>
        <span>{last ? `${shortDate(last.date)} · ${format(last.value)}` : ''}</span>
      </div>
      <p className="mt-2 flex items-center gap-2 pl-14 text-[11px] text-muted">
        <span className="inline-block w-5 border-t-2 border-dashed border-muted" aria-hidden="true" /> ritmo médio do período
      </p>
    </div>
  )
}

type HBarProps = { value: number; max: number; tone: string }

export function HBar({ value, max, tone }: HBarProps) {
  const width = max <= 0 || value <= 0 ? 0 : Math.max(2, Math.round((value / max) * 100))
  return (
    <span className="block h-2.5 w-full overflow-hidden rounded-full bg-raised">
      <span className={`block h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
    </span>
  )
}
