import { describe, expect, it } from 'vitest'
import { computeBalances, totalSpent } from '../../src/shared/balances'
import type { Entry, Member } from '../../src/shared/contract'
import { simplifyDebts, entryImpact } from '../../src/shared/settle'
import { splitEqual } from '../../src/shared/split'

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const stamp = '2026-12-04T00:00:00.000Z'

function expense(id: string, amount: number, paidBy: string, ids: string[]): Entry {
  return {
    id,
    kind: 'expense',
    description: id,
    amount,
    paidBy,
    date: '2026-12-04',
    splitMode: 'equal',
    shares: splitEqual(amount, ids),
    createdAt: stamp,
    updatedAt: stamp,
  }
}

function payment(id: string, amount: number, from: string, to: string): Entry {
  return { id, kind: 'payment', amount, from, to, date: '2026-12-04', createdAt: stamp, updatedAt: stamp }
}

const members = (ids: string[]): Member[] => ids.map((id) => ({ id, name: id }))

describe('reference example', () => {
  it('joao pays 150 split between three', () => {
    const entries = [expense('e1', 15000, 'joao', ['joao', 'maria', 'pedro'])]
    const balances = computeBalances(members(['joao', 'maria', 'pedro']), entries)
    const net = Object.fromEntries(balances.map((b) => [b.memberId, b.net]))
    expect(net).toEqual({ joao: 10000, maria: -5000, pedro: -5000 })
    expect(simplifyDebts(balances)).toEqual([
      { from: 'maria', to: 'joao', amount: 5000 },
      { from: 'pedro', to: 'joao', amount: 5000 },
    ])
    expect(totalSpent(entries)).toBe(15000)
  })
})

describe('computeBalances', () => {
  it('separates expense totals from payments', () => {
    const entries = [expense('e1', 9000, 'a', ['a', 'b', 'c']), payment('p1', 3000, 'b', 'a')]
    const [a, b] = computeBalances(members(['a', 'b', 'c']), entries)
    expect(a).toMatchObject({ paid: 9000, consumed: 3000 + 3000, paidExpenses: 9000, consumedExpenses: 3000, net: 3000 })
    expect(b).toMatchObject({ paid: 3000, consumed: 3000, paidExpenses: 0, consumedExpenses: 3000, net: 0 })
  })

  it('ignores unknown members', () => {
    const balances = computeBalances(members(['a']), [expense('e', 100, 'ghost', ['ghost', 'a'])])
    expect(balances).toHaveLength(1)
    expect(balances[0]!.consumed).toBe(50)
  })

  it('sums to zero in 200 random scenarios', () => {
    const random = mulberry32(42)
    for (let scenario = 0; scenario < 200; scenario++) {
      const count = 2 + Math.floor(random() * 7)
      const ids = Array.from({ length: count }, (_, i) => `m${i}`)
      const entries: Entry[] = []
      const total = 1 + Math.floor(random() * 15)
      for (let i = 0; i < total; i++) {
        const amount = 1 + Math.floor(random() * 100000)
        if (random() < 0.2) {
          const from = ids[Math.floor(random() * count)]!
          const to = ids[(ids.indexOf(from) + 1) % count]!
          entries.push(payment(`p${i}`, amount, from, to))
        } else {
          const participants = ids.filter(() => random() < 0.6)
          const chosen = participants.length > 0 ? participants : [ids[0]!]
          entries.push(expense(`e${i}`, amount, ids[Math.floor(random() * count)]!, chosen))
        }
      }
      const balances = computeBalances(members(ids), entries)
      expect(balances.reduce((sum, b) => sum + b.net, 0)).toBe(0)
      const transfers = simplifyDebts(balances)
      expect(transfers.length).toBeLessThanOrEqual(count - 1)
      const applied = new Map(balances.map((b) => [b.memberId, b.net]))
      for (const t of transfers) {
        applied.set(t.from, applied.get(t.from)! + t.amount)
        applied.set(t.to, applied.get(t.to)! - t.amount)
      }
      expect([...applied.values()].every((v) => v === 0)).toBe(true)
    }
  })
})

describe('simplifyDebts', () => {
  const net = (values: Record<string, number>) => Object.entries(values).map(([memberId, n]) => ({ memberId, net: n }))

  it('handles two people', () => {
    expect(simplifyDebts(net({ a: 500, b: -500 }))).toEqual([{ from: 'b', to: 'a', amount: 500 }])
  })

  it('cancels a cycle', () => {
    const entries = [
      expense('1', 1000, 'a', ['b']),
      expense('2', 1000, 'b', ['c']),
      expense('3', 1000, 'c', ['a']),
    ]
    const balances = computeBalances(members(['a', 'b', 'c']), entries)
    expect(simplifyDebts(balances)).toEqual([])
  })

  it('handles five people with at most four transfers', () => {
    const transfers = simplifyDebts(net({ a: 7000, b: 3000, c: -2000, d: -3000, e: -5000 }))
    expect(transfers.length).toBeLessThanOrEqual(4)
    expect(transfers.reduce((s, t) => s + t.amount, 0)).toBe(10000)
  })

  it('returns nothing when everyone is settled', () => {
    expect(simplifyDebts(net({ a: 0, b: 0, c: 0 }))).toEqual([])
  })

  it('is deterministic on ties', () => {
    const result = simplifyDebts(net({ a: 100, b: 100, c: -100, d: -100 }))
    expect(result).toEqual([
      { from: 'c', to: 'a', amount: 100 },
      { from: 'd', to: 'b', amount: 100 },
    ])
  })
})

describe('simplifyDebts with priority receivers', () => {
  const net = (values: Record<string, number>) => Object.entries(values).map(([memberId, n]) => ({ memberId, net: n }))
  const priority = (pairs: Record<string, string>) => new Map(Object.entries(pairs))

  it('sends the largest possible part to the priority receiver', () => {
    const balances = net({ ana: 7000, eduardo: 3000, palito: -10000 })
    expect(simplifyDebts(balances)).toEqual([
      { from: 'palito', to: 'ana', amount: 7000 },
      { from: 'palito', to: 'eduardo', amount: 3000 },
    ])
    expect(simplifyDebts(balances, priority({ palito: 'eduardo' }))).toEqual([
      { from: 'palito', to: 'eduardo', amount: 3000 },
      { from: 'palito', to: 'ana', amount: 7000 },
    ])
  })

  it('pays everything to the priority receiver when the credit allows', () => {
    const balances = net({ ana: 7000, eduardo: 20000, palito: -5000, bia: -22000 })
    const transfers = simplifyDebts(balances, priority({ palito: 'eduardo' }))
    expect(transfers.filter((t) => t.from === 'palito')).toEqual([{ from: 'palito', to: 'eduardo', amount: 5000 }])
  })

  it('ignores a priority receiver who is not owed anything', () => {
    const balances = net({ ana: 5000, bia: -2000, caio: -3000 })
    expect(simplifyDebts(balances, priority({ bia: 'caio' }))).toEqual(simplifyDebts(balances))
    expect(simplifyDebts(balances, priority({ bia: 'ninguem' }))).toEqual(simplifyDebts(balances))
  })

  it('gives the larger debtor the first claim on a shared priority receiver', () => {
    const balances = net({ eduardo: 6000, ana: 9000, palito: -5000, bia: -10000 })
    const transfers = simplifyDebts(balances, priority({ palito: 'eduardo', bia: 'eduardo' }))
    expect(transfers.filter((t) => t.to === 'eduardo')).toEqual([
      { from: 'bia', to: 'eduardo', amount: 6000 },
    ])
  })

  it('always settles every balance', () => {
    const random = mulberry32(7)
    for (let round = 0; round < 200; round++) {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f']
      const values = ids.map(() => Math.round((random() - 0.5) * 20000))
      values[0] = (values[0] ?? 0) - values.reduce((sum, value) => sum + value, 0)
      const balances = ids.map((id, index) => ({ memberId: id, net: values[index]! }))
      const priorities = new Map(ids.map((id) => [id, ids[Math.floor(random() * ids.length)]!]))
      const applied = new Map(ids.map((id, index) => [id, values[index]!]))
      for (const t of simplifyDebts(balances, priorities)) {
        expect(t.amount).toBeGreaterThan(0)
        applied.set(t.from, applied.get(t.from)! + t.amount)
        applied.set(t.to, applied.get(t.to)! - t.amount)
      }
      expect([...applied.values()].every((value) => value === 0)).toBe(true)
    }
  })
})

describe('entryImpact', () => {
  const e = expense('e', 9000, 'a', ['a', 'b', 'c'])

  it('lent for the payer', () => {
    expect(entryImpact(e, 'a')).toEqual({ kind: 'lent', amount: 6000 })
  })

  it('borrowed for a participant', () => {
    expect(entryImpact(e, 'b')).toEqual({ kind: 'borrowed', amount: 3000 })
  })

  it('none for uninvolved or fully self-paid', () => {
    expect(entryImpact(e, 'z')).toEqual({ kind: 'none', amount: 0 })
    expect(entryImpact(expense('s', 500, 'a', ['a']), 'a')).toEqual({ kind: 'none', amount: 0 })
  })

  it('handles payments', () => {
    const p = payment('p', 1000, 'a', 'b')
    expect(entryImpact(p, 'a')).toEqual({ kind: 'lent', amount: 1000 })
    expect(entryImpact(p, 'b')).toEqual({ kind: 'borrowed', amount: 1000 })
    expect(entryImpact(p, 'c')).toEqual({ kind: 'none', amount: 0 })
  })

  it('payer who is not a participant lent the full amount', () => {
    expect(entryImpact(expense('x', 1000, 'a', ['b']), 'a')).toEqual({ kind: 'lent', amount: 1000 })
  })
})
