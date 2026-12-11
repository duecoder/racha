import { describe, expect, it } from 'vitest'
import { computeBalances } from '../../src/shared/balances'
import type { Entry, Member } from '../../src/shared/contract'
import { SCENARIOS, namedTransfers } from '../../src/shared/scenarios'
import { simplifyDebts } from '../../src/shared/settle'

const stamp = '2026-12-04T00:00:00.000Z'

function build(scenario: (typeof SCENARIOS)[number]) {
  const members: Member[] = scenario.members.map((name) => ({ id: name, name }))
  const entries: Entry[] = [
    ...scenario.expenses.map((expense, index): Entry => {
      const shares = Object.entries(expense.shares).map(([memberId, amount]) => ({ memberId, amount }))
      return {
        id: `e${index}`,
        kind: 'expense',
        description: expense.description,
        amount: shares.reduce((sum, share) => sum + share.amount, 0),
        paidBy: expense.paidBy,
        date: '2026-12-04',
        splitMode: 'exact',
        shares,
        createdAt: stamp,
        updatedAt: stamp,
      }
    }),
    ...(scenario.payments ?? []).map(
      (payment, index): Entry => ({ id: `p${index}`, kind: 'payment', ...payment, date: '2026-12-04', createdAt: stamp, updatedAt: stamp }),
    ),
  ]
  return { members, entries }
}

describe('settlement scenarios', () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.id}: ${scenario.title}`, () => {
      const { members, entries } = build(scenario)
      const balances = computeBalances(members, entries)
      const priorities = new Map(Object.entries(scenario.priorities))
      const transfers = simplifyDebts(balances, priorities)
      expect(namedTransfers(transfers, (id) => id)).toEqual(scenario.expected)
    })
  }

  it('uses unique ids and only known members', () => {
    expect(new Set(SCENARIOS.map((scenario) => scenario.id)).size).toBe(SCENARIOS.length)
    for (const scenario of SCENARIOS) {
      const known = new Set(scenario.members)
      for (const [from, to] of Object.entries(scenario.priorities)) expect([known.has(from), known.has(to)]).toEqual([true, true])
      for (const expense of scenario.expenses) {
        expect(known.has(expense.paidBy)).toBe(true)
        for (const name of Object.keys(expense.shares)) expect(known.has(name)).toBe(true)
      }
    }
  })
})
