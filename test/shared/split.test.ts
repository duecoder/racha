import { describe, expect, it } from 'vitest'
import { checkExact, splitEqual, sumShares } from '../../src/shared/split'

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
