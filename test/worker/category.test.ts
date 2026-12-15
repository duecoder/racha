import { beforeEach, describe, expect, it } from 'vitest'
import type { ExpenseEntry, GroupState } from '../../src/shared/contract'
import { addMember, api, post, put, resetDb } from './helpers'

beforeEach(resetDb)

async function entries(): Promise<ExpenseEntry[]> {
  return ((await (await api('/state')).json()) as GroupState).entries as ExpenseEntry[]
}

const body = (paidBy: string, ids: string[], extra: Record<string, unknown> = {}) => ({
  kind: 'expense',
  description: 'Jantar',
  amount: 3000,
  paidBy,
  date: '2026-12-04',
  split: { mode: 'equal', memberIds: ids },
  ...extra,
})

describe('entry category', () => {
  it('stores an optional category and lets it be cleared', async () => {
    const a = await addMember('Ana')
    const b = await addMember('Bruno')
    const created = await post('/entries', body(a, [a, b], { category: 'bar' }))
    expect(created.status).toBe(201)
    const id = ((await created.json()) as { id: string }).id
    expect((await entries())[0]?.category).toBe('bar')
    expect((await put(`/entries/${id}`, body(a, [a, b], { category: 'mercado' }))).status).toBe(200)
    expect((await entries())[0]?.category).toBe('mercado')
    expect((await put(`/entries/${id}`, body(a, [a, b], { category: null }))).status).toBe(200)
    expect((await entries())[0]?.category).toBeUndefined()
  })

  it('keeps entries without a category and rejects unknown ones', async () => {
    const a = await addMember('Ana')
    const b = await addMember('Bruno')
    expect((await post('/entries', body(a, [a, b]))).status).toBe(201)
    expect((await entries())[0]?.category).toBeUndefined()
    expect((await post('/entries', body(a, [a, b], { category: 'inventada' }))).status).toBe(400)
  })

  it('stores the category on items entries too', async () => {
    const a = await addMember('Ana')
    const res = await post('/entries', {
      kind: 'expense',
      description: 'Pizzaria',
      amount: 0,
      paidBy: a,
      date: '2026-12-04',
      category: 'restaurante',
      split: { mode: 'items', items: [{ name: 'Pizza', amount: 5000, memberIds: [a] }], serviceFee: 0, discount: 0 },
    })
    expect(res.status).toBe(201)
    expect((await entries())[0]?.category).toBe('restaurante')
  })
})
