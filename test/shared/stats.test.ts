import { describe, expect, it } from 'vitest'
import type { Entry, ExpenseEntry } from '../../src/shared/contract'
import {
  amountFor,
  byCategory,
  compactBRL,
  cumulative,
  dailyTotals,
  dayWeekdayLabel,
  overview,
  settlementProgress,
  shortDate,
  topExpenses,
} from '../../src/shared/stats'

function expense(id: string, date: string, amount: number, shares: [string, number][], extra: Partial<ExpenseEntry> = {}): ExpenseEntry {
  return {
    id,
    kind: 'expense',
    description: id,
    amount,
    paidBy: 'a',
    date,
    splitMode: 'exact',
    shares: shares.map(([memberId, value]) => ({ memberId, amount: value })),
    createdAt: '',
    updatedAt: '',
    ...extra,
  }
}

const payment: Entry = { id: 'p', kind: 'payment', amount: 2500, from: 'b', to: 'a', date: '2026-12-06', createdAt: '', updatedAt: '' }

const entries: Entry[] = [
  expense('e1', '2026-12-04', 3000, [['a', 1500], ['b', 1500]], { category: 'mercado' }),
  expense('e2', '2026-12-04', 1000, [['a', 1000]]),
  expense('e3', '2026-12-07', 6000, [['a', 2000], ['b', 4000]], { category: 'bar' }),
  payment,
]

describe('stats', () => {
  it('sums per day including empty days and ignoring payments', () => {
    const days = dailyTotals(entries)
    expect(days.map((day) => day.date)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'])
    expect(days.map((day) => day.total)).toEqual([4000, 0, 0, 6000])
    expect(days.map((day) => day.count)).toEqual([2, 0, 0, 1])
  })

  it('crosses month and year boundaries and daylight saving without skipping days', () => {
    const days = dailyTotals([expense('x', '2026-12-30', 100, [['a', 100]]), expense('y', '2027-01-02', 100, [['a', 100]])])
    expect(days.map((day) => day.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    const spring = dailyTotals([expense('x', '2026-10-17', 100, [['a', 100]]), expense('y', '2026-10-20', 100, [['a', 100]])])
    expect(spring).toHaveLength(4)
  })

  it('handles empty and single-day data and caps very long ranges', () => {
    expect(dailyTotals([])).toEqual([])
    expect(dailyTotals([payment])).toEqual([])
    expect(dailyTotals([expense('x', '2026-12-04', 100, [['a', 100]])])).toHaveLength(1)
    const long = dailyTotals([expense('x', '2020-01-01', 100, [['a', 100]]), expense('y', '2026-12-04', 100, [['a', 100]])])
    expect(long).toHaveLength(400)
    expect(long[long.length - 1]?.date).toBe('2026-12-04')
  })

  it('filters by member using shares', () => {
    expect(amountFor(entries[2] as ExpenseEntry, 'b')).toBe(4000)
    expect(amountFor(entries[2] as ExpenseEntry, 'zz')).toBe(0)
    const days = dailyTotals(entries, 'b')
    expect(days.map((day) => day.total)).toEqual([1500, 0, 0, 4000])
    expect(dailyTotals(entries, 'zz')).toEqual([])
  })

  it('accumulates', () => {
    expect(cumulative(dailyTotals(entries)).map((day) => day.total)).toEqual([4000, 4000, 4000, 10000])
    expect(cumulative(dailyTotals(entries)).map((day) => day.count)).toEqual([2, 2, 2, 3])
  })

  it('computes the overview', () => {
    const result = overview(entries)
    expect(result.total).toBe(10000)
    expect(result.count).toBe(3)
    expect(result.days).toBe(4)
    expect(result.perDay).toBe(2500)
    expect(result.firstDate).toBe('2026-12-04')
    expect(result.lastDate).toBe('2026-12-07')
    expect(result.biggest?.id).toBe('e3')
    expect(overview([])).toEqual({ total: 0, count: 0, firstDate: null, lastDate: null, days: 0, perDay: 0, biggest: null })
    expect(overview(entries, 'b').total).toBe(5500)
  })

  it('ranks the biggest expenses deterministically', () => {
    expect(topExpenses(entries, 2).map((entry) => entry.id)).toEqual(['e3', 'e1'])
    expect(topExpenses(entries, 5, 'a').map((entry) => entry.id)).toEqual(['e3', 'e1', 'e2'])
  })

  it('groups by category with an uncategorized bucket', () => {
    const rows = byCategory(entries)
    expect(rows.map((row) => [row.category, row.total])).toEqual([
      ['bar', 6000],
      [null, 1000],
      ['mercado', 3000],
    ].sort((a, b) => (b[1] as number) - (a[1] as number)))
    expect(byCategory(entries, 'b').map((row) => row.category)).toEqual(['bar', 'mercado'])
  })

  it('measures settlement progress', () => {
    expect(settlementProgress(entries, [{ from: 'b', to: 'a', amount: 7500 }])).toEqual({ settled: 2500, pending: 7500, percent: 25 })
    expect(settlementProgress([], [])).toEqual({ settled: 0, pending: 0, percent: 0 })
  })

  it('formats labels', () => {
    expect(shortDate('2026-12-04')).toBe('04/12')
    expect(dayWeekdayLabel('2026-12-04')).toBe('sex')
    expect(compactBRL(95_00)).toBe('R$ 95')
    expect(compactBRL(1_250_00)).toBe('R$ 1,3 mil')
    expect(compactBRL(25_000_00)).toBe('R$ 25 mil')
    expect(compactBRL(2_500_000_00)).toBe('R$ 2,5 mi')
  })
})
