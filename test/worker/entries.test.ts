import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry, GroupState } from '../../src/shared/contract'
import { addGroup, addMember, api, memberFor, post, put, resetDb } from './helpers'

beforeEach(resetDb)

async function state(): Promise<GroupState> {
  return (await api('/state')).json() as Promise<GroupState>
}

async function trio() {
  const a = await addMember('Ana')
  const b = await addMember('Bruno')
  const c = await addMember('Caio')
  return { a, b, c }
}

const expense = (paidBy: string, amount: number, split: unknown, description = 'Mercado') => ({
  kind: 'expense',
  description,
  amount,
  paidBy,
  date: '2026-12-04',
  split,
})

describe('create entries', () => {
  it('creates an equal expense and computes balances', async () => {
    const { a, b, c } = await trio()
    const res = await post('/entries', expense(a, 9000, { mode: 'equal', memberIds: [a, b, c] }))
    expect(res.status).toBe(201)
    const entry = (await res.json()) as Extract<Entry, { kind: 'expense' }>
    expect(entry.shares.map((s) => s.amount)).toEqual([3000, 3000, 3000])
    const s = await state()
    expect(s.totalSpent).toBe(9000)
    expect(s.balances.find((x) => x.memberId === a)?.net).toBe(6000)
    expect(s.settlements).toHaveLength(2)
    expect(s.settlements.every((t) => t.to === a && t.amount === 3000)).toBe(true)
  })

  it('splits remainder cents deterministically', async () => {
    const { a, b, c } = await trio()
    const res = await post('/entries', expense(a, 1000, { mode: 'equal', memberIds: [a, b, c] }))
    const entry = (await res.json()) as Extract<Entry, { kind: 'expense' }>
    expect(entry.shares.reduce((sum, x) => sum + x.amount, 0)).toBe(1000)
    expect(entry.shares.map((x) => x.amount).sort()).toEqual([333, 333, 334])
  })

  it('creates an exact expense and drops zero shares', async () => {
    const { a, b, c } = await trio()
    const split = {
      mode: 'exact',
      shares: [
        { memberId: a, amount: 4000 },
        { memberId: b, amount: 6000 },
        { memberId: c, amount: 0 },
      ],
    }
    const res = await post('/entries', expense(c, 10000, split, 'Pizza'))
    expect(res.status).toBe(201)
    const entry = (await res.json()) as Extract<Entry, { kind: 'expense' }>
    expect(entry.splitMode).toBe('exact')
    expect(entry.shares).toHaveLength(2)
  })

  it('creates a payment that reduces the debt', async () => {
    const { a, b } = await trio()
    await post('/entries', expense(a, 2000, { mode: 'equal', memberIds: [a, b] }))
    const res = await post('/entries', { kind: 'payment', amount: 1000, from: b, to: a, date: '2026-12-05' })
    expect(res.status).toBe(201)
    const s = await state()
    expect(s.settlements).toEqual([])
    expect(s.totalSpent).toBe(2000)
    const bruno = s.balances.find((x) => x.memberId === b)!
    expect(bruno).toMatchObject({ paid: 1000, consumed: 1000, paidExpenses: 0, consumedExpenses: 1000 })
  })
})

describe('weights split', () => {
  it('creates a weighted expense, persists weights and exposes the mode', async () => {
    const { a, b, c } = await trio()
    const split = {
      mode: 'weights',
      weights: [
        { memberId: a, weight: 10 },
        { memberId: b, weight: 5 },
        { memberId: c, weight: 0 },
      ],
    }
    const res = await post('/entries', expense(a, 30000, split, 'Casa'))
    expect(res.status).toBe(201)
    const entry = (await res.json()) as Extract<Entry, { kind: 'expense' }>
    expect(entry.splitMode).toBe('weights')
    expect(entry.shares).toEqual([
      { memberId: a, amount: 20000, weight: 10 },
      { memberId: b, amount: 10000, weight: 5 },
    ].sort((x, y) => (x.memberId < y.memberId ? -1 : 1)))

    const s = await state()
    const stored = s.entries[0] as Extract<Entry, { kind: 'expense' }>
    expect(stored.splitMode).toBe('weights')
    expect(stored.shares.every((share) => share.weight !== undefined)).toBe(true)
    expect(s.balances.find((x) => x.memberId === a)?.net).toBe(10000)
    expect(s.balances.find((x) => x.memberId === b)?.net).toBe(-10000)
  })

  it('edits between modes without leaking weights', async () => {
    const { a, b } = await trio()
    const created = (await (
      await post('/entries', expense(a, 1000, { mode: 'weights', weights: [{ memberId: a, weight: 1 }, { memberId: b, weight: 3 }] }))
    ).json()) as Entry
    const res = await put(`/entries/${created.id}`, expense(a, 1000, { mode: 'equal', memberIds: [a, b] }))
    expect(res.status).toBe(200)
    const s = await state()
    const stored = s.entries[0] as Extract<Entry, { kind: 'expense' }>
    expect(stored.splitMode).toBe('equal')
    expect(stored.shares.some((share) => share.weight !== undefined)).toBe(false)
  })

  it('rejects invalid weights', async () => {
    const { a, b } = await trio()
    const body = (weights: unknown) => expense(a, 1000, { mode: 'weights', weights })
    expect((await post('/entries', body([]))).status).toBe(400)
    expect((await post('/entries', body([{ memberId: a, weight: 0 }]))).status).toBe(400)
    expect((await post('/entries', body([{ memberId: a, weight: -1 }, { memberId: b, weight: 2 }]))).status).toBe(400)
    expect((await post('/entries', body([{ memberId: a, weight: 1 }, { memberId: a, weight: 2 }]))).status).toBe(400)
    expect((await post('/entries', body([{ memberId: a, weight: 1.5 }]))).status).toBe(400)
    expect((await post('/entries', body([{ memberId: 'ghost', weight: 2 }]))).status).toBe(400)
  })
})

describe('validation', () => {
  it('rejects unknown members', async () => {
    const { a } = await trio()
    expect((await post('/entries', expense('ghost', 100, { mode: 'equal', memberIds: [a] }))).status).toBe(400)
    expect((await post('/entries', expense(a, 100, { mode: 'equal', memberIds: [a, 'ghost'] }))).status).toBe(400)
    expect(
      (await post('/entries', { kind: 'payment', amount: 100, from: a, to: 'ghost', date: '2026-12-04' })).status,
    ).toBe(400)
  })

  it('rejects bad exact splits', async () => {
    const { a, b } = await trio()
    const wrongSum = { mode: 'exact', shares: [{ memberId: a, amount: 100 }, { memberId: b, amount: 100 }] }
    expect((await post('/entries', expense(a, 300, wrongSum))).status).toBe(400)
    const dup = { mode: 'exact', shares: [{ memberId: a, amount: 100 }, { memberId: a, amount: 100 }] }
    expect((await post('/entries', expense(a, 200, dup))).status).toBe(400)
    const negative = { mode: 'exact', shares: [{ memberId: a, amount: -100 }, { memberId: b, amount: 300 }] }
    expect((await post('/entries', expense(a, 200, negative))).status).toBe(400)
    expect((await post('/entries', expense(a, 200, { mode: 'exact', shares: [] }))).status).toBe(400)
  })

  it('rejects bad equal splits', async () => {
    const { a } = await trio()
    expect((await post('/entries', expense(a, 100, { mode: 'equal', memberIds: [] }))).status).toBe(400)
    expect((await post('/entries', expense(a, 100, { mode: 'equal', memberIds: [a, a] }))).status).toBe(400)
  })

  it('rejects a payment to oneself', async () => {
    const { a } = await trio()
    expect((await post('/entries', { kind: 'payment', amount: 100, from: a, to: a, date: '2026-12-04' })).status).toBe(400)
  })

  it('enforces amount, description and date limits', async () => {
    const { a } = await trio()
    const split = { mode: 'equal', memberIds: [a] }
    expect((await post('/entries', expense(a, 0, split))).status).toBe(422)
    expect((await post('/entries', expense(a, 100_000_001, split))).status).toBe(422)
    expect((await post('/entries', expense(a, 100_000_000, split))).status).toBe(201)
    expect((await post('/entries', expense(a, 100, split, ' '))).status).toBe(422)
    expect((await post('/entries', expense(a, 100, split, 'x'.repeat(81)))).status).toBe(422)
    expect((await post('/entries', expense(a, 10.5, split))).status).toBe(400)
    expect((await post('/entries', { ...expense(a, 100, split), date: '2026-02-31' })).status).toBe(400)
    expect((await post('/entries', { ...expense(a, 100, split), date: 'ontem' })).status).toBe(400)
  })

  it('limits the number of entries', async () => {
    const { a } = await trio()
    const statements = Array.from({ length: 2000 }, (_, i) =>
      env.DB.prepare(
        `INSERT INTO entries (id, kind, amount, from_id, to_id, date, created_at, updated_at, group_id)
         VALUES (?, 'payment', 1, ?, ?, '2026-12-04', 'x', 'x', 'g1')`,
      ).bind(`e${i}`, a, a),
    )
    await env.DB.batch(statements)
    const res = await post('/entries', expense(a, 100, { mode: 'equal', memberIds: [a] }))
    expect(res.status).toBe(422)
  })
})

describe('update and delete', () => {
  it('replaces shares when editing', async () => {
    const { a, b, c } = await trio()
    const created = (await (await post('/entries', expense(a, 9000, { mode: 'equal', memberIds: [a, b, c] }))).json()) as Entry
    const res = await put(`/entries/${created.id}`, expense(b, 5000, { mode: 'equal', memberIds: [a, b] }, 'Uber'))
    expect(res.status).toBe(200)
    const updated = (await res.json()) as Extract<Entry, { kind: 'expense' }>
    expect(updated.id).toBe(created.id)
    expect(updated.createdAt).toBe(created.createdAt)
    expect(updated.shares.map((x) => x.amount)).toEqual([2500, 2500])
    const s = await state()
    expect(s.entries).toHaveLength(1)
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_shares').first<{ n: number }>()
    expect(count?.n).toBe(2)
    expect(s.balances.find((x) => x.memberId === c)?.net).toBe(0)
  })

  it('can switch an entry between expense and payment', async () => {
    const { a, b } = await trio()
    const created = (await (await post('/entries', expense(a, 1000, { mode: 'equal', memberIds: [a, b] }))).json()) as Entry
    const res = await put(`/entries/${created.id}`, { kind: 'payment', amount: 700, from: a, to: b, date: '2026-12-06' })
    expect(res.status).toBe(200)
    const s = await state()
    expect(s.entries[0]).toMatchObject({ kind: 'payment', amount: 700 })
    expect(s.totalSpent).toBe(0)
  })

  it('returns 404 and validates on update', async () => {
    const { a } = await trio()
    const body = expense(a, 100, { mode: 'equal', memberIds: [a] })
    expect((await put('/entries/nope', body)).status).toBe(404)
    const created = (await (await post('/entries', body)).json()) as Entry
    expect((await put(`/entries/${created.id}`, expense('ghost', 100, { mode: 'equal', memberIds: [a] }))).status).toBe(400)
  })

  it('soft deletes an entry: hidden everywhere but kept in the database', async () => {
    const { a, b } = await trio()
    const created = (await (await post('/entries', expense(a, 1000, { mode: 'equal', memberIds: [a, b] }))).json()) as Entry
    expect((await api(`/entries/${created.id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await api(`/entries/${created.id}`, { method: 'DELETE' })).status).toBe(404)
    const row = await env.DB.prepare('SELECT deleted_at FROM entries WHERE id = ?').bind(created.id).first<{ deleted_at: string | null }>()
    expect(row?.deleted_at).not.toBeNull()
    const shares = await env.DB.prepare('SELECT COUNT(*) AS n FROM entry_shares WHERE entry_id = ?').bind(created.id).first<{ n: number }>()
    expect(shares?.n).toBe(2)
    const after = await state()
    expect(after.totalSpent).toBe(0)
    expect(after.entries).toHaveLength(0)
    expect((await put(`/entries/${created.id}`, expense(a, 500, { mode: 'equal', memberIds: [a] }))).status).toBe(404)
  })
})

describe('state and export', () => {
  it('orders entries by date desc', async () => {
    const { a } = await trio()
    const split = { mode: 'equal', memberIds: [a] }
    await post('/entries', { ...expense(a, 100, split, 'antiga'), date: '2026-12-01' })
    await post('/entries', { ...expense(a, 100, split, 'nova'), date: '2026-12-09' })
    const s = await state()
    expect(s.entries.map((e) => (e.kind === 'expense' ? e.description : ''))).toEqual(['nova', 'antiga'])
  })

  it('exports the full state as an attachment', async () => {
    const { a } = await trio()
    await post('/entries', expense(a, 100, { mode: 'equal', memberIds: [a] }))
    const res = await api('/export')
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="racha-\d{4}-\d{2}-\d{2}\.json"$/)
    const body = (await res.json()) as GroupState
    expect(body.members).toHaveLength(3)
    expect(body.entries).toHaveLength(1)
  })
})

describe('resending the same entry', () => {
  const payload = (id: string, member: string, amount: number) => ({ id, ...expense(member, amount, { mode: 'equal', memberIds: [member] }) })

  it('keeps a single entry, with the latest content', async () => {
    const { a } = await trio()
    const id = crypto.randomUUID()
    expect((await post('/entries', payload(id, a, 9000))).status).toBe(201)
    const again = await post('/entries', payload(id, a, 9000))
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ id, amount: 9000, canEdit: true })
    expect((await post('/entries', payload(id, a, 7000))).status).toBe(200)
    expect((await state()).entries).toMatchObject([{ id, amount: 7000 }])
  })

  it('keeps a single entry when both requests arrive together', async () => {
    const { a, b } = await trio()
    const id = crypto.randomUUID()
    const body = { id, kind: 'payment', amount: 500, from: a, to: b, date: '2026-12-04' }
    const results = await Promise.all([post('/entries', body), post('/entries', body), post('/entries', body)])
    expect(results.every((res) => res.ok)).toBe(true)
    expect((await state()).entries).toHaveLength(1)
  })

  it('never touches an entry of someone else, of another group or already deleted', async () => {
    const { a } = await trio()
    const ana = await memberFor('ana@example.com', 'Ana Conta')
    const id = crypto.randomUUID()
    await post('/entries', payload(id, a, 9000))
    expect((await post('/entries', payload(id, a, 100), ana.cookie)).status).toBe(409)
    await addGroup('g2')
    const bia = await memberFor('bia@example.com', 'Bia', 'g2')
    expect((await post('/groups/g2/entries', payload(id, bia.id, 100), bia.cookie)).status).toBe(409)
    expect((await state()).entries).toMatchObject([{ id, amount: 9000 }])
    expect((await api(`/entries/${id}`, { method: 'DELETE' })).status).toBe(204)
    const gone = await post('/entries', payload(id, a, 9000))
    expect(gone.status).toBe(409)
    expect(await gone.json()).toMatchObject({ error: { code: 'already_removed' } })
    expect((await state()).entries).toHaveLength(0)
    expect((await post('/entries', payload('nao-e-uuid', a, 9000))).status).toBe(400)
  })
})
