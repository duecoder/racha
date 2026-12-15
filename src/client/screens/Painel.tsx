import { CheckCircle2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { categoryLabel } from '../../shared/categories'
import { formatBRL } from '../../shared/money'
import {
  byCategory,
  compactBRL,
  cumulative,
  dailyTotals,
  dayWeekdayLabel,
  overview,
  settlementProgress,
  shortDate,
  topExpenses,
} from '../../shared/stats'
import { Avatar } from '../components/Avatar'
import { BarChart, HBar, LineChart } from '../components/charts'
import { SummarySkeleton } from '../components/Skeleton'
import { Select } from '../components/Select'
import { openEntry } from './Resumo'
import { makeNames } from '../names'
import { useApp } from '../store'

type Metric = 'spent' | 'cumulative' | 'count'

const METRICS: { id: Metric; label: string }[] = [
  { id: 'spent', label: 'Gasto' },
  { id: 'cumulative', label: 'Acumulado' },
  { id: 'count', label: 'Quantidade' },
]

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card space-y-4 p-5" aria-label={title}>
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-raised p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
      {hint ? <p className="mt-0.5 truncate text-xs text-muted">{hint}</p> : null}
    </div>
  )
}

export function Painel() {
  const { state, meId } = useApp()
  const [metric, setMetric] = useState<Metric>('spent')
  const [person, setPerson] = useState('')
  const [day, setDay] = useState<string | null>(null)

  const memberId = person === '' ? undefined : person
  const entries = state?.entries
  const data = useMemo(() => {
    if (!entries) return null
    const days = dailyTotals(entries, memberId)
    return {
      days,
      running: cumulative(days),
      summary: overview(entries, memberId),
      top: topExpenses(entries, 5, memberId),
      categories: byCategory(entries, memberId),
    }
  }, [entries, memberId])

  if (!state || !data) return <SummarySkeleton />

  const names = makeNames(state)
  const { days, running, summary, top, categories } = data
  const progress = settlementProgress(state.entries, state.settlements)
  const active = state.balances.filter((balance) => balance.paid > 0 || balance.consumed > 0)
  const maxBar = Math.max(1, ...active.map((balance) => Math.max(balance.paidExpenses, balance.consumedExpenses)))
  const sortedPeople = [...active].sort((a, b) => b.net - a.net)
  const sharePeople = person === '' ? Math.max(1, active.length) : 1
  const hasCategories = categories.some((row) => row.category !== null)
  const chosenName = memberId ? names(memberId) : null
  const dayEntries = day ? state.entries.filter((entry) => entry.kind === 'expense' && entry.date === day) : []

  const bars = days.map((item) => ({
    key: item.date,
    label: shortDate(item.date),
    value: metric === 'count' ? item.count : item.total,
  }))

  return (
    <div className="space-y-5">
      <h2 className="text-2xl font-bold">Painel do grupo</h2>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="painel-person" className="label">
            Ver
          </label>
          <Select
            id="painel-person"
            label="Ver"
            value={person}
            onChange={(value) => {
              setPerson(value)
              setDay(null)
            }}
            options={[{ value: '', label: 'Grupo todo' }, ...state.members.map((member) => ({ value: member.id, label: member.id === meId ? `${member.name} (você)` : member.name }))]}
          />
        </div>
      </div>

      {summary.count === 0 ? (
        <div className="card p-6 text-center">
          <p className="text-lg font-bold">Sem dados ainda</p>
          <p className="mt-1 text-sm text-muted">
            {chosenName ? `${chosenName} ainda não consumiu nada.` : 'Lance a primeira despesa para ver o painel.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Stat label={chosenName ? `Consumo de ${chosenName}` : 'Total gasto'} value={formatBRL(summary.total)} hint={`${summary.count} ${summary.count === 1 ? 'despesa' : 'despesas'}`} />
            <Stat label="Média por dia" value={formatBRL(summary.perDay)} hint={`${summary.days} ${summary.days === 1 ? 'dia' : 'dias'} · ${shortDate(summary.firstDate!)} a ${shortDate(summary.lastDate!)}`} />
            <Stat label={chosenName ? 'Média por despesa' : 'Por pessoa'} value={formatBRL(Math.round(summary.total / (chosenName ? summary.count : sharePeople)))} hint={chosenName ? undefined : `${sharePeople} ${sharePeople === 1 ? 'pessoa' : 'pessoas'}`} />
            <Stat label="Maior despesa" value={summary.biggest ? formatBRL(summary.biggest.amount) : '-'} hint={summary.biggest?.description} />
          </div>

          <Section title="Por dia">
            <div className="flex gap-1.5 rounded-full bg-raised p-1" role="tablist" aria-label="Métrica">
              {METRICS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={metric === item.id}
                  className={`min-h-9 flex-1 rounded-full px-2 text-sm font-semibold ${metric === item.id ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'}`}
                  onClick={() => {
                    setMetric(item.id)
                    setDay(null)
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {metric === 'cumulative' ? (
              <LineChart
                points={running.map((item) => ({ date: item.date, value: item.total }))}
                format={formatBRL}
                axis={compactBRL}
                ariaLabel={`Gasto acumulado: ${formatBRL(summary.total)} em ${summary.days} dias`}
              />
            ) : (
              <BarChart
                bars={bars}
                format={metric === 'count' ? (value) => `${value} ${value === 1 ? 'despesa' : 'despesas'}` : formatBRL}
                axis={metric === 'count' ? (value) => String(value) : compactBRL}
                selected={day}
                onSelect={(key) => setDay(day === key ? null : key)}
                ariaLabel={metric === 'count' ? 'Número de despesas por dia' : 'Gasto por dia'}
              />
            )}
            {day && metric !== 'cumulative' ? (
              <div className="rounded-2xl bg-raised p-3">
                <p className="px-1 text-sm font-semibold">
                  {dayWeekdayLabel(day)}, {shortDate(day)} · {formatBRL(days.find((item) => item.date === day)?.total ?? 0)}
                </p>
                {dayEntries.length === 0 ? (
                  <p className="px-1 pt-1 text-sm text-muted">Nenhuma despesa neste dia.</p>
                ) : (
                  <ul className="mt-1">
                    {dayEntries.map((entry) =>
                      entry.kind === 'expense' ? (
                        <li key={entry.id}>
                          <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-1 text-left hover:bg-ink/6" onClick={() => openEntry(entry)}>
                            <span className="min-w-0 truncate text-[15px]">{entry.description}</span>
                            <span className="shrink-0 text-[15px] font-semibold">{formatBRL(entry.amount)}</span>
                          </button>
                        </li>
                      ) : null,
                    )}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted">Toque numa barra para ver as despesas do dia.</p>
            )}
          </Section>
        </>
      )}

      {person === '' && sortedPeople.length > 0 ? (
        <Section title="Quem pagou e quem consumiu">
          <ul className="space-y-4">
            {sortedPeople.map((balance) => (
              <li key={balance.memberId} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Avatar name={names(balance.memberId)} src={state.members.find((member) => member.id === balance.memberId)?.avatar} size={28} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{balance.memberId === meId ? `${names(balance.memberId)} (você)` : names(balance.memberId)}</span>
                  <span className={`shrink-0 text-sm font-semibold ${balance.net > 0 ? 'text-positive' : balance.net < 0 ? 'text-negative' : 'text-muted'}`}>
                    {balance.net > 0 ? '+' : balance.net < 0 ? '−' : ''}
                    {formatBRL(Math.abs(balance.net))}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-[11px] text-muted">Pagou</span>
                    <HBar value={balance.paidExpenses} max={maxBar} tone="bg-brand" />
                    <span className="w-20 shrink-0 text-right text-xs">{formatBRL(balance.paidExpenses)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-[11px] text-muted">Consumiu</span>
                    <HBar value={balance.consumedExpenses} max={maxBar} tone="bg-positive/70" />
                    <span className="w-20 shrink-0 text-right text-xs">{formatBRL(balance.consumedExpenses)}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">O valor à direita é o saldo atual, já contando os acertos feitos.</p>
        </Section>
      ) : null}

      {hasCategories ? (
        <Section title="Por categoria">
          <ul className="space-y-3">
            {categories.map((row) => (
              <li key={row.category ?? 'none'} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-[15px]">
                  <span className="min-w-0 truncate">{row.category ? categoryLabel(row.category) : 'Sem categoria'}</span>
                  <span className="shrink-0 font-semibold">
                    {formatBRL(row.total)} <span className="text-xs font-normal text-muted">{Math.round((row.total / Math.max(1, summary.total)) * 100)}%</span>
                  </span>
                </div>
                <HBar value={row.total} max={categories[0]?.total ?? 1} tone={row.category ? 'bg-brand' : 'bg-muted/50'} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {top.length > 0 ? (
        <Section title="Maiores despesas">
          <ul>
            {top.map((entry, index) => (
              <li key={entry.id}>
                <button type="button" className="flex min-h-14 w-full items-center gap-3 rounded-lg text-left hover:bg-ink/4" onClick={() => openEntry(entry)}>
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-sm font-bold text-brand">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{entry.description}</span>
                    <span className="block truncate text-xs text-muted">
                      {names(entry.paidBy)} pagou · {shortDate(entry.date)}
                    </span>
                  </span>
                  <span className="shrink-0 text-[15px] font-semibold">{formatBRL(memberId ? (entry.shares.find((share) => share.memberId === memberId)?.amount ?? 0) : entry.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {person === '' ? (
        <Section title="Acertos">
          {progress.settled + progress.pending === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <CheckCircle2 size={18} className="text-positive" /> Nada a acertar por enquanto.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-end justify-between">
                <p className="text-3xl font-bold">{progress.percent}%</p>
                <p className="text-sm text-muted">{progress.pending === 0 ? 'Tudo acertado' : `Falta ${formatBRL(progress.pending)}`}</p>
              </div>
              <HBar value={progress.percent} max={100} tone="bg-positive" />
              <p className="text-xs text-muted">{formatBRL(progress.settled)} já acertado em pagamentos registrados.</p>
            </div>
          )}
        </Section>
      ) : null}
    </div>
  )
}
