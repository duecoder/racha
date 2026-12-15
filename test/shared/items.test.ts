import { describe, expect, it } from 'vitest'
import { percentOf, splitItems, toggleBrush } from '../../src/shared/items'
import type { ReceiptItem } from '../../src/shared/items'
import { sumShares } from '../../src/shared/split'

const members = ['a', 'b', 'c', 'd']

function ok(items: ReceiptItem[], serviceFee = 0, discount = 0, memberIds = members) {
  const result = splitItems({ items, serviceFee, discount, memberIds })
  if (!result.ok) throw new Error(result.reason)
  return result
}

function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

describe('splitItems', () => {
  it('splits an item among all members', () => {
    const result = ok([{ id: 'i1', name: 'Pizza', amount: 4000, memberIds: members }])
    expect(result.total).toBe(4000)
    expect(result.shares).toEqual(members.map((memberId) => ({ memberId, amount: 1000 })))
  })

  it('charges a single-member item to that member only', () => {
    const result = ok([{ id: 'i1', name: 'Suco', amount: 750, memberIds: ['c'] }])
    expect(result.shares).toEqual([{ memberId: 'c', amount: 750 }])
  })

  it('gives leftover cents to the first ids', () => {
    const result = ok([{ id: 'i1', name: 'Porcao', amount: 1000, memberIds: ['c', 'b', 'a'] }])
    expect(result.shares).toEqual([
      { memberId: 'a', amount: 334 },
      { memberId: 'b', amount: 333 },
      { memberId: 'c', amount: 333 },
    ])
  })

  it('applies a 10% service fee proportionally', () => {
    const result = ok(
      [
        { id: 'i1', name: 'A', amount: 6000, memberIds: ['a'] },
        { id: 'i2', name: 'B', amount: 4000, memberIds: ['b'] },
      ],
      1000,
    )
    expect(result.total).toBe(11000)
    expect(result.shares).toEqual([
      { memberId: 'a', amount: 6600 },
      { memberId: 'b', amount: 4400 },
    ])
  })

  it('applies a discount proportionally', () => {
    const result = ok(
      [
        { id: 'i1', name: 'A', amount: 6000, memberIds: ['a'] },
        { id: 'i2', name: 'B', amount: 4000, memberIds: ['b'] },
      ],
      0,
      1000,
    )
    expect(result.total).toBe(9000)
    expect(result.shares).toEqual([
      { memberId: 'a', amount: 5400 },
      { memberId: 'b', amount: 3600 },
    ])
  })

  it('distributes fee cents that do not divide evenly', () => {
    const result = ok(
      [
        { id: 'i1', name: 'A', amount: 100, memberIds: ['a'] },
        { id: 'i2', name: 'B', amount: 100, memberIds: ['b'] },
        { id: 'i3', name: 'C', amount: 100, memberIds: ['c'] },
      ],
      100,
    )
    expect(result.shares.map((s) => s.amount)).toEqual([134, 133, 133])
    expect(result.total).toBe(400)
  })

  it('combines fee and discount and sorts by id', () => {
    const result = ok(
      [
        { id: 'i1', name: 'A', amount: 3333, memberIds: ['d', 'a'] },
        { id: 'i2', name: 'B', amount: 1234, memberIds: ['b'] },
      ],
      457,
      321,
    )
    expect(result.total).toBe(3333 + 1234 + 457 - 321)
    expect(result.shares.map((s) => s.memberId)).toEqual(['a', 'b', 'd'])
    expect(sumShares(result.shares)).toBe(result.total)
    expect(result.shares.every((s) => s.amount >= 0)).toBe(true)
  })

  it('keeps sum equal to total over many random cases', () => {
    const random = seeded(20261215)
    for (let round = 0; round < 500; round++) {
      const count = 1 + Math.floor(random() * 8)
      const items: ReceiptItem[] = Array.from({ length: count }, (_, index) => {
        const chosen = members.filter(() => random() < 0.5)
        return {
          id: `i${index}`,
          name: `item ${index}`,
          amount: 1 + Math.floor(random() * 20000),
          memberIds: chosen.length > 0 ? chosen : [members[Math.floor(random() * members.length)]!],
        }
      })
      const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0)
      const fee = Math.floor(random() * itemsTotal * 0.2)
      const discount = Math.floor(random() * itemsTotal)
      const result = ok(items, fee, discount)
      expect(result.total).toBe(itemsTotal + fee - discount)
      expect(sumShares(result.shares)).toBe(result.total)
      expect(result.shares.every((s) => Number.isInteger(s.amount) && s.amount >= 0)).toBe(true)
      const ids = result.shares.map((s) => s.memberId)
      expect(ids).toEqual([...ids].sort())
    }
  })

  it('is deterministic regardless of member order in the item', () => {
    const a = ok([{ id: 'i1', name: 'X', amount: 1001, memberIds: ['a', 'b', 'c'] }], 33)
    const b = ok([{ id: 'i1', name: 'X', amount: 1001, memberIds: ['c', 'a', 'b'] }], 33)
    expect(a).toEqual(b)
  })

  describe('errors', () => {
    const base = { id: 'i1', name: 'A', amount: 1000, memberIds: ['a'] }

    it('rejects an empty list', () => {
      expect(splitItems({ items: [], serviceFee: 0, discount: 0, memberIds: members })).toEqual({
        ok: false,
        reason: 'empty',
      })
    })

    it('rejects an item without members', () => {
      expect(splitItems({ items: [{ ...base, memberIds: [] }], serviceFee: 0, discount: 0, memberIds: members })).toEqual({
        ok: false,
        reason: 'item_without_members',
        itemId: 'i1',
      })
    })

    it('rejects unknown members', () => {
      expect(splitItems({ items: [{ ...base, memberIds: ['zz'] }], serviceFee: 0, discount: 0, memberIds: members })).toEqual({
        ok: false,
        reason: 'unknown_member',
        itemId: 'i1',
        memberId: 'zz',
      })
    })

    it('rejects non-positive or fractional item amounts', () => {
      for (const amount of [0, -5, 10.5]) {
        const result = splitItems({ items: [{ ...base, amount }], serviceFee: 0, discount: 0, memberIds: members })
        expect(result).toEqual({ ok: false, reason: 'invalid_item_amount', itemId: 'i1' })
      }
    })

    it('rejects duplicate item ids', () => {
      const result = splitItems({ items: [base, base], serviceFee: 0, discount: 0, memberIds: members })
      expect(result).toEqual({ ok: false, reason: 'duplicate_item', itemId: 'i1' })
    })

    it('rejects invalid adjustments', () => {
      expect(splitItems({ items: [base], serviceFee: -1, discount: 0, memberIds: members })).toEqual({
        ok: false,
        reason: 'invalid_adjustment',
      })
      expect(splitItems({ items: [base], serviceFee: 0, discount: 1.5, memberIds: members })).toEqual({
        ok: false,
        reason: 'invalid_adjustment',
      })
    })

    it('rejects a discount larger than the items', () => {
      expect(splitItems({ items: [base], serviceFee: 500, discount: 1001, memberIds: members })).toEqual({
        ok: false,
        reason: 'discount_too_large',
      })
    })

    it('rejects a zero total', () => {
      expect(splitItems({ items: [base], serviceFee: 0, discount: 1000, memberIds: members })).toEqual({
        ok: false,
        reason: 'total_out_of_range',
      })
    })

    it('rejects a total above the limit', () => {
      const big = { ...base, amount: 100_000_000 }
      expect(splitItems({ items: [big], serviceFee: 1, discount: 0, memberIds: members })).toEqual({
        ok: false,
        reason: 'total_out_of_range',
      })
    })
  })
})

describe('toggleBrush', () => {
  it('adds the brushed people when any is missing', () => {
    expect(toggleBrush(['a'], ['a', 'b'])).toEqual(['a', 'b'])
    expect(toggleBrush([], ['c'])).toEqual(['c'])
  })

  it('removes the brushed people when all are present', () => {
    expect(toggleBrush(['a', 'b', 'c'], ['a', 'b'])).toEqual(['c'])
    expect(toggleBrush(['a'], ['a'])).toEqual([])
  })

  it('does nothing without a brush', () => {
    expect(toggleBrush(['a'], [])).toEqual(['a'])
  })
})

describe('percentOf', () => {
  it('rounds to cents', () => {
    expect(percentOf(12345, 10)).toBe(1235)
    expect(percentOf(0, 10)).toBe(0)
    expect(percentOf(1000, 10)).toBe(100)
  })
})
