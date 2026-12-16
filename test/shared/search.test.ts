import { describe, expect, it } from 'vitest'
import type { Entry } from '../../src/shared/contract'
import { entrySearchText, matchesQuery, normalizeText } from '../../src/shared/search'

const names = (id: string) => ({ a: 'Ana', b: 'Bruno', c: 'Cátia' })[id] ?? 'Alguém'

const expense: Entry = {
  id: 'e1',
  kind: 'expense',
  description: 'Pão de açúcar',
  amount: 4590,
  paidBy: 'a',
  date: '2026-12-10',
  category: 'mercado',
  splitMode: 'equal',
  shares: [
    { memberId: 'a', amount: 2295 },
    { memberId: 'c', amount: 2295 },
  ],
  items: [{ id: 'i1', name: 'Cerveja', amount: 1200, memberIds: ['a'] }],
  createdBy: 'b',
  createdAt: '',
  updatedAt: '',
}

const payment: Entry = { id: 'p1', kind: 'payment', amount: 1000, from: 'b', to: 'a', date: '2026-12-11', createdAt: '', updatedAt: '' }

const text = (entry: Entry) => entrySearchText(entry, names)

describe('search', () => {
  it('normalizes accents and case', () => {
    expect(normalizeText('  PÃO Açúcar ')).toBe('pao acucar')
  })

  it.each(['pao', 'ACUCAR', 'ana', 'bruno', 'catia', 'mercado', 'cerveja', '45,90', '45.90', '4590', '12,00', 'pao ana'])('matches expense by %s', (query) => {
    expect(matchesQuery(text(expense), query)).toBe(true)
  })

  it.each(['pizza', '99,99', 'pao pizza'])('does not match %s', (query) => {
    expect(matchesQuery(text(expense), query)).toBe(false)
  })

  it('matches payments by parties and label', () => {
    expect(matchesQuery(text(payment), 'acerto bruno')).toBe(true)
    expect(matchesQuery(text(payment), '10')).toBe(true)
  })

  it('matches only at the start of words', () => {
    expect(matchesQuery(text(expense), 'm')).toBe(true)
    expect(matchesQuery(text(payment), 'm')).toBe(false)
    expect(matchesQuery(text(expense), 'ucar')).toBe(false)
    expect(matchesQuery(text(expense), 'ercado')).toBe(false)
  })

  it('treats an empty query as match all', () => {
    expect(matchesQuery(text(expense), '  ')).toBe(true)
  })
})
