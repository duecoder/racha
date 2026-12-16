import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ExpenseEntry, GroupState } from '../../src/shared/contract'
import { addMember, api, post, put, resetDb } from './helpers'

beforeEach(resetDb)

async function state(): Promise<GroupState> {
  return (await api('/state')).json() as Promise<GroupState>
}

async function trio() {
  return { a: await addMember('Ana'), b: await addMember('Bruno'), c: await addMember('Caio') }
}

const body = (paidBy: string, split: unknown, amount = 0) => ({
  kind: 'expense',
  description: 'Restaurante',
  amount,
  paidBy,
  date: '2026-12-04',
  split,
})

const itemsSplit = (items: unknown[], serviceFee = 0, discount = 0) => ({ mode: 'items', items, serviceFee, discount })

async function errorOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code
}

describe('items split', () => {
  it('computes shares and total on the server and stores items', async () => {
    const { a, b, c } = await trio()
    const res = await post(
      '/entries',
      body(a, itemsSplit([{ name: ' Pizza ', amount: 6000, memberIds: [a, b, c] }, { name: 'Suco', amount: 1000, memberIds: [c] }], 700, 0), 1),
    )
    expect(res.status).toBe(201)
    const entry = (await res.json()) as ExpenseEntry
    expect(entry.amount).toBe(7700)
    expect(entry.splitMode).toBe('items')
    expect(entry.serviceFee).toBe(700)
    expect(entry.items?.map((item) => item.name)).toEqual(['Pizza', 'Suco'])
    expect(entry.shares.reduce((sum, share) => sum + share.amount, 0)).toBe(7700)

    const read = (await state()).entries.find((item) => item.id === entry.id) as ExpenseEntry
    expect(read.splitMode).toBe('items')
    expect(read.amount).toBe(7700)
    expect(read.serviceFee).toBe(700)
    expect(read.discount).toBe(0)
    expect(read.items?.map((item) => [item.name, item.amount, [...item.memberIds].sort()])).toEqual([
      ['Pizza', 6000, [a, b, c].sort()],
      ['Suco', 1000, [c]],
    ])
    expect(read.shares).toEqual(entry.shares)
    const exported = (await (await api('/export')).json()) as GroupState
    expect((exported.entries[0] as ExpenseEntry).items).toHaveLength(2)
    const cShare = read.shares.find((share) => share.memberId === c)!.amount
    expect((await state()).balances.find((item) => item.memberId === c)?.consumed).toBe(cShare)
  })

  it('applies discount proportionally', async () => {
    const { a, b } = await trio()
    const res = await post('/entries', body(a, itemsSplit([{ name: 'A', amount: 3000, memberIds: [a] }, { name: 'B', amount: 1000, memberIds: [b] }], 0, 400)))
    const entry = (await res.json()) as ExpenseEntry
    expect(entry.amount).toBe(3600)
    expect(entry.shares.find((share) => share.memberId === a)?.amount).toBe(2700)
    expect(entry.shares.find((share) => share.memberId === b)?.amount).toBe(900)
  })

  it('switches between items and other modes consistently', async () => {
    const { a, b } = await trio()
    const created = (await (await post('/entries', body(a, itemsSplit([{ name: 'A', amount: 2000, memberIds: [a, b] }])))).json()) as ExpenseEntry

    const toEqual = await put(`/entries/${created.id}`, body(a, { mode: 'equal', memberIds: [a, b] }, 3000))
    expect(toEqual.status).toBe(200)
    let read = (await state()).entries[0] as ExpenseEntry
    expect(read.splitMode).toBe('equal')
    expect(read.items).toBeUndefined()
    expect(read.serviceFee).toBeUndefined()
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_items').first<{ n: number }>())?.n).toBe(0)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_item_shares').first<{ n: number }>())?.n).toBe(0)

    await put(`/entries/${created.id}`, body(a, itemsSplit([{ name: 'X', amount: 500, memberIds: [b] }, { name: 'Y', amount: 700, memberIds: [a] }], 120, 20)))
    read = (await state()).entries[0] as ExpenseEntry
    expect(read.splitMode).toBe('items')
    expect(read.amount).toBe(1300)
    expect(read.items?.map((item) => item.name)).toEqual(['X', 'Y'])

    await put(`/entries/${created.id}`, body(a, itemsSplit([{ name: 'Z', amount: 900, memberIds: [a, b] }])))
    read = (await state()).entries[0] as ExpenseEntry
    expect(read.items?.map((item) => item.name)).toEqual(['Z'])
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_items').first<{ n: number }>())?.n).toBe(1)
  })

  it('keeps items of a soft deleted entry', async () => {
    const { a, b } = await trio()
    const created = (await (await post('/entries', body(a, itemsSplit([{ name: 'A', amount: 2000, memberIds: [a, b] }])))).json()) as ExpenseEntry
    expect((await api(`/entries/${created.id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_items').first<{ n: number }>())?.n).toBe(1)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_item_shares').first<{ n: number }>())?.n).toBe(2)
  })

  it('keeps old modes untouched', async () => {
    const { a, b } = await trio()
    const res = await post('/entries', body(a, { mode: 'equal', memberIds: [a, b] }, 1001))
    const entry = (await res.json()) as ExpenseEntry
    expect(entry.amount).toBe(1001)
    expect(entry.items).toBeUndefined()
  })

  it('rejects bad shapes with 400', async () => {
    const { a } = await trio()
    expect((await post('/entries', body(a, { mode: 'items', items: [{ name: 'A', amount: 1.5, memberIds: [a] }], serviceFee: 0, discount: 0 }))).status).toBe(400)
    expect((await post('/entries', body(a, { mode: 'items', items: [] }))).status).toBe(400)
  })

  it('rejects limit violations with 422', async () => {
    const { a } = await trio()
    const item = { name: 'A', amount: 1000, memberIds: [a] }
    const cases: [unknown, string][] = [
      [itemsSplit([{ ...item, name: '   ' }]), 'invalid_item_name'],
      [itemsSplit([{ ...item, name: 'x'.repeat(61) }]), 'invalid_item_name'],
      [itemsSplit([{ ...item, amount: 0 }]), 'invalid_amount'],
      [itemsSplit([{ ...item, amount: 100_000_001 }]), 'invalid_amount'],
      [itemsSplit([item], -1), 'invalid_adjustment'],
      [itemsSplit([item], 0, -5), 'invalid_adjustment'],
      [itemsSplit([item], 100_000_001), 'invalid_amount'],
      [itemsSplit([item], 100_000_000), 'invalid_amount'],
      [itemsSplit(Array.from({ length: 81 }, () => item)), 'too_many_items'],
    ]
    for (const [split, code] of cases) {
      const res = await post('/entries', body(a, split))
      expect([res.status, await errorOf(res)]).toEqual([422, code])
    }
  })

  it('rejects rule violations with 400', async () => {
    const { a } = await trio()
    const item = { name: 'A', amount: 1000, memberIds: [a] }
    const cases: [unknown, string][] = [
      [itemsSplit([]), 'invalid_split'],
      [itemsSplit([{ ...item, memberIds: [] }]), 'invalid_split'],
      [itemsSplit([{ ...item, memberIds: [a, a] }]), 'invalid_split'],
      [itemsSplit([item], 0, 1001), 'invalid_split'],
      [itemsSplit([{ ...item, memberIds: ['ghost'] }]), 'unknown_member'],
    ]
    for (const [split, code] of cases) {
      const res = await post('/entries', body(a, split))
      expect([res.status, await errorOf(res)]).toEqual([400, code])
    }
  })

  it('accepts a body larger than the default limit', async () => {
    const { a } = await trio()
    const items = Array.from({ length: 80 }, (_, index) => ({ name: `Item ${index} ${'x'.repeat(40)}`, amount: 100, memberIds: [a] }))
    const res = await post('/entries', body(a, itemsSplit(items)))
    expect(res.status).toBe(201)
    const huge = await post('/entries', body(a, itemsSplit([{ name: 'A'.repeat(140_000), amount: 100, memberIds: [a] }])))
    expect(huge.status).toBe(413)
  })
})
