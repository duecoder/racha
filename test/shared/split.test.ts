import { describe, expect, it } from 'vitest'
import { checkExact, checkWeights, splitEqual, splitWeighted, sumShares } from '../../src/shared/split'

describe('splitEqual', () => {
  it('splits without remainder', () => {
    expect(splitEqual(900, ['c', 'a', 'b'])).toEqual([
      { memberId: 'a', amount: 300 },
      { memberId: 'b', amount: 300 },
      { memberId: 'c', amount: 300 },
    ])
  })

  it('gives remainder 1 to the first id', () => {
    expect(splitEqual(1000, ['c', 'b', 'a']).map((s) => s.amount)).toEqual([334, 333, 333])
  })

  it('gives remainder 2 to the first two ids', () => {
    expect(splitEqual(1001, ['a', 'b', 'c']).map((s) => s.amount)).toEqual([334, 334, 333])
  })

  it('handles one person and empty list', () => {
    expect(splitEqual(777, ['x'])).toEqual([{ memberId: 'x', amount: 777 }])
    expect(splitEqual(777, [])).toEqual([])
  })

  it('is stable regardless of input order and deduplicates', () => {
    expect(splitEqual(1000, ['b', 'a', 'c', 'a'])).toEqual(splitEqual(1000, ['c', 'a', 'b']))
    expect(sumShares(splitEqual(1000, ['a', 'b', 'c']))).toBe(1000)
  })
})

describe('checkExact', () => {
  const shares = [
    { memberId: 'a', amount: 4000 },
    { memberId: 'b', amount: 3500 },
    { memberId: 'c', amount: 2500 },
  ]

  it('accepts a matching sum', () => {
    expect(checkExact(10000, shares)).toEqual({ ok: true })
  })

  it('reports the difference when the sum is wrong', () => {
    expect(checkExact(10320, shares)).toEqual({ ok: false, reason: 'sum', difference: 320 })
    expect(checkExact(9900, shares)).toEqual({ ok: false, reason: 'sum', difference: -100 })
  })

  it('rejects empty, negative, duplicate and all zero', () => {
    expect(checkExact(100, []).ok).toBe(false)
    expect(checkExact(100, [{ memberId: 'a', amount: -1 }, { memberId: 'b', amount: 101 }])).toMatchObject({ reason: 'negative' })
    expect(checkExact(100, [{ memberId: 'a', amount: 50 }, { memberId: 'a', amount: 50 }])).toMatchObject({ reason: 'duplicate' })
    expect(checkExact(0, [{ memberId: 'a', amount: 0 }])).toMatchObject({ reason: 'zero' })
  })

  it('allows zero shares next to positive ones', () => {
    expect(checkExact(100, [{ memberId: 'a', amount: 100 }, { memberId: 'b', amount: 0 }])).toEqual({ ok: true })
  })
})

describe('splitWeighted', () => {
  it('splits proportionally to the weights', () => {
    const shares = splitWeighted(30000, [
      { memberId: 'a', weight: 10 },
      { memberId: 'b', weight: 5 },
      { memberId: 'c', weight: 5 },
    ])
    expect(shares.map((s) => s.amount)).toEqual([15000, 7500, 7500])
    expect(shares.map((s) => s.weight)).toEqual([10, 5, 5])
  })

  it('always sums to the total and gives leftover cents to the largest remainders', () => {
    const shares = splitWeighted(1000, [
      { memberId: 'a', weight: 1 },
      { memberId: 'b', weight: 1 },
      { memberId: 'c', weight: 1 },
    ])
    expect(shares.map((s) => s.amount)).toEqual([334, 333, 333])
    expect(sumShares(shares)).toBe(1000)
  })

  it('ignores zero weights and is independent of input order', () => {
    const a = splitWeighted(1001, [{ memberId: 'c', weight: 3 }, { memberId: 'a', weight: 2 }, { memberId: 'b', weight: 0 }])
    const b = splitWeighted(1001, [{ memberId: 'a', weight: 2 }, { memberId: 'b', weight: 0 }, { memberId: 'c', weight: 3 }])
    expect(a).toEqual(b)
    expect(a.map((s) => s.memberId)).toEqual(['a', 'c'])
    expect(sumShares(a)).toBe(1001)
  })

  it('returns nothing when all weights are zero', () => {
    expect(splitWeighted(100, [{ memberId: 'a', weight: 0 }])).toEqual([])
    expect(splitWeighted(100, [])).toEqual([])
  })

  it('keeps the sum for many random-like cases', () => {
    for (let amount = 1; amount < 400; amount += 7) {
      const shares = splitWeighted(amount, [
        { memberId: 'a', weight: 3 },
        { memberId: 'b', weight: 7 },
        { memberId: 'c', weight: 11 },
        { memberId: 'd', weight: 1 },
      ])
      expect(sumShares(shares)).toBe(amount)
    }
  })
})

describe('checkWeights', () => {
  it('accepts valid weights and reports the total', () => {
    expect(checkWeights([{ memberId: 'a', weight: 3 }, { memberId: 'b', weight: 0 }])).toEqual({ ok: true, total: 3 })
  })

  it('rejects empty, invalid, duplicate and all zero', () => {
    expect(checkWeights([])).toEqual({ ok: false, reason: 'empty' })
    expect(checkWeights([{ memberId: 'a', weight: -1 }])).toEqual({ ok: false, reason: 'invalid' })
    expect(checkWeights([{ memberId: 'a', weight: 1.5 }])).toEqual({ ok: false, reason: 'invalid' })
    expect(checkWeights([{ memberId: 'a', weight: 10_001 }])).toEqual({ ok: false, reason: 'invalid' })
    expect(checkWeights([{ memberId: 'a', weight: 1 }, { memberId: 'a', weight: 1 }])).toEqual({ ok: false, reason: 'duplicate' })
    expect(checkWeights([{ memberId: 'a', weight: 0 }])).toEqual({ ok: false, reason: 'zero' })
  })
})
