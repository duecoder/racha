import type { CategoryId } from './categories'
import type { Entry, ExpenseEntry, Transfer } from './contract'

export type DayTotal = { date: string; total: number; count: number }

export type Overview = {
  total: number
  count: number
  firstDate: string | null
  lastDate: string | null
  days: number
  perDay: number
  biggest: ExpenseEntry | null
}

export type CategoryTotal = { category: CategoryId | null; total: number; count: number }

export type SettlementProgress = { settled: number; pending: number; percent: number }

const DAY_MS = 86_400_000
const MAX_DAYS = 400

function expensesOf(entries: Entry[]): ExpenseEntry[] {
  return entries.filter((entry): entry is ExpenseEntry => entry.kind === 'expense')
}

function toMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function amountFor(entry: ExpenseEntry, memberId?: string): number {
  if (!memberId) return entry.amount
  return entry.shares.reduce((sum, share) => (share.memberId === memberId ? sum + share.amount : sum), 0)
}

export function dailyTotals(entries: Entry[], memberId?: string): DayTotal[] {
  const expenses = expensesOf(entries)
  if (expenses.length === 0) return []
  const byDate = new Map<string, DayTotal>()
  for (const entry of expenses) {
    const amount = amountFor(entry, memberId)
    if (amount === 0) continue
    const day = byDate.get(entry.date) ?? { date: entry.date, total: 0, count: 0 }
    day.total += amount
    day.count += 1
    byDate.set(entry.date, day)
  }
  if (byDate.size === 0) return []
  const dates = [...byDate.keys()].sort()
  const first = toMs(dates[0]!)
  const last = toMs(dates[dates.length - 1]!)
  const start = Math.max(first, last - (MAX_DAYS - 1) * DAY_MS)
  const result: DayTotal[] = []
  for (let ms = start; ms <= last; ms += DAY_MS) {
    const date = toIso(ms)
    result.push(byDate.get(date) ?? { date, total: 0, count: 0 })
  }
  return result
}

export function cumulative(days: DayTotal[]): DayTotal[] {
  let total = 0
  let count = 0
  return days.map((day) => {
    total += day.total
    count += day.count
    return { date: day.date, total, count }
  })
}

export function overview(entries: Entry[], memberId?: string): Overview {
  const expenses = expensesOf(entries).filter((entry) => amountFor(entry, memberId) > 0)
  if (expenses.length === 0) return { total: 0, count: 0, firstDate: null, lastDate: null, days: 0, perDay: 0, biggest: null }
  const dates = expenses.map((entry) => entry.date).sort()
  const firstDate = dates[0]!
  const lastDate = dates[dates.length - 1]!
  const days = Math.round((toMs(lastDate) - toMs(firstDate)) / DAY_MS) + 1
  const total = expenses.reduce((sum, entry) => sum + amountFor(entry, memberId), 0)
  const biggest = expenses.reduce((best, entry) => (amountFor(entry, memberId) > amountFor(best, memberId) ? entry : best), expenses[0]!)
  return { total, count: expenses.length, firstDate, lastDate, days, perDay: Math.round(total / days), biggest }
}

export function topExpenses(entries: Entry[], limit: number, memberId?: string): ExpenseEntry[] {
  return expensesOf(entries)
    .filter((entry) => amountFor(entry, memberId) > 0)
    .sort((a, b) => amountFor(b, memberId) - amountFor(a, memberId) || (a.date < b.date ? 1 : -1) || (a.id < b.id ? -1 : 1))
    .slice(0, limit)
}

export function byCategory(entries: Entry[], memberId?: string): CategoryTotal[] {
  const map = new Map<CategoryId | null, CategoryTotal>()
  for (const entry of expensesOf(entries)) {
    const amount = amountFor(entry, memberId)
    if (amount === 0) continue
    const key = entry.category ?? null
    const row = map.get(key) ?? { category: key, total: 0, count: 0 }
    row.total += amount
    row.count += 1
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => b.total - a.total || (String(a.category) < String(b.category) ? -1 : 1))
}

export function settlementProgress(entries: Entry[], pending: Transfer[]): SettlementProgress {
  const settled = entries.reduce((sum, entry) => (entry.kind === 'payment' ? sum + entry.amount : sum), 0)
  const left = pending.reduce((sum, transfer) => sum + transfer.amount, 0)
  const all = settled + left
  return { settled, pending: left, percent: all === 0 ? 0 : Math.round((settled / all) * 100) }
}

export function dayWeekdayLabel(date: string): string {
  return ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(`${date}T00:00:00Z`).getUTCDay()]!
}

export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`
}

export function compactBRL(cents: number): string {
  const reais = cents / 100
  if (reais >= 1_000_000) return `R$ ${(reais / 1_000_000).toFixed(1).replace('.', ',')} mi`
  if (reais >= 10_000) return `R$ ${Math.round(reais / 1000)} mil`
  if (reais >= 1000) return `R$ ${(reais / 1000).toFixed(1).replace('.', ',')} mil`
  return `R$ ${Math.round(reais)}`
}
