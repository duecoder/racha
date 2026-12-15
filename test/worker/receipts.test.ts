import { beforeEach, describe, expect, it } from 'vitest'
import type { GroupState } from '../../src/shared/contract'
import { addMember, api, post, resetDb } from './helpers'

beforeEach(resetDb)

const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD'

function putReceipt(id: string, image: string) {
  return api(`/entries/${id}/receipt`, { method: 'PUT', body: JSON.stringify({ image }) })
}

async function newExpense(): Promise<string> {
  const a = await addMember('Ana')
  const res = await post('/entries', {
    kind: 'expense',
    description: 'Mercado',
    amount: 1000,
    paidBy: a,
    date: '2026-12-04',
    split: { mode: 'equal', memberIds: [a] },
  })
  return ((await res.json()) as { id: string }).id
}

async function hasReceipt(id: string): Promise<boolean> {
  const state = (await (await api('/state')).json()) as GroupState
  const entry = state.entries.find((item) => item.id === id)
  return entry?.kind === 'expense' && entry.hasReceipt === true
}

describe('receipts', () => {
  it('stores, flags, returns and removes a receipt', async () => {
    const id = await newExpense()
    expect(await hasReceipt(id)).toBe(false)
    expect((await putReceipt(id, IMAGE)).status).toBe(204)
    expect(await hasReceipt(id)).toBe(true)
    expect(await (await api(`/entries/${id}/receipt`)).json()).toEqual({ image: IMAGE })
    expect((await putReceipt(id, `${IMAGE}AAAA`)).status).toBe(204)
    expect(await (await api(`/entries/${id}/receipt`)).json()).toEqual({ image: `${IMAGE}AAAA` })
    expect((await api(`/entries/${id}/receipt`, { method: 'DELETE' })).status).toBe(204)
    expect(await hasReceipt(id)).toBe(false)
    expect((await api(`/entries/${id}/receipt`)).status).toBe(404)
  })

  it('accepts images larger than the regular body limit but rejects huge ones', async () => {
    const id = await newExpense()
    const big = `data:image/jpeg;base64,${'A'.repeat(300_000)}`
    expect((await putReceipt(id, big)).status).toBe(204)
    const huge = `data:image/jpeg;base64,${'A'.repeat(900_000)}`
    expect((await putReceipt(id, huge)).status).toBe(413)
    const over = `data:image/jpeg;base64,${'A'.repeat(750_000)}`
    expect((await putReceipt(id, over)).status).toBe(400)
  })

  it('rejects invalid images and unknown entries', async () => {
    const id = await newExpense()
    expect((await putReceipt(id, 'data:text/html;base64,AAAA')).status).toBe(400)
    expect((await putReceipt('nope', IMAGE)).status).toBe(404)
    expect((await api('/entries/nope/receipt', { method: 'DELETE' })).status).toBe(404)
  })

  it('stores a proof on a payment, flags it and drops it with the payment', async () => {
    const a = await addMember('Bia')
    const b = await addMember('Caio')
    const payment = (await (await post('/entries', { kind: 'payment', amount: 500, from: a, to: b, date: '2026-12-04' })).json()) as { id: string }
    expect((await putReceipt(payment.id, IMAGE)).status).toBe(204)
    const state = (await (await api('/state')).json()) as GroupState
    expect(state.entries.find((entry) => entry.id === payment.id)).toMatchObject({ kind: 'payment', hasReceipt: true })
    expect(await (await api(`/entries/${payment.id}/receipt`)).json()).toEqual({ image: IMAGE })
    expect((await api(`/entries/${payment.id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await api(`/entries/${payment.id}/receipt`)).status).toBe(404)
  })

  it('keeps the receipt on edit and drops it when the expense is deleted', async () => {
    const id = await newExpense()
    await putReceipt(id, IMAGE)
    const state = (await (await api('/state')).json()) as GroupState
    const entry = state.entries[0]!
    expect(entry.kind).toBe('expense')
    const a = state.members[0]!.id
    const res = await api(`/entries/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ kind: 'expense', description: 'Feira', amount: 2000, paidBy: a, date: '2026-12-04', split: { mode: 'equal', memberIds: [a] } }),
    })
    expect(res.status).toBe(200)
    expect(await hasReceipt(id)).toBe(true)
    expect((await api(`/entries/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await api(`/entries/${id}/receipt`)).status).toBe(404)
  })
})
