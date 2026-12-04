import type { Entry, Member, MemberBalance } from './contract'

export function computeBalances(members: Member[], entries: Entry[]): MemberBalance[] {
  const map = new Map<string, MemberBalance>()
  for (const member of members) {
    map.set(member.id, {
      memberId: member.id,
      paid: 0,
      consumed: 0,
      net: 0,
      paidExpenses: 0,
      consumedExpenses: 0,
    })
  }

  for (const entry of entries) {
    if (entry.kind === 'expense') {
      const payer = map.get(entry.paidBy)
      if (payer) {
        payer.paid += entry.amount
        payer.paidExpenses += entry.amount
      }
      for (const share of entry.shares) {
        const target = map.get(share.memberId)
        if (target) {
          target.consumed += share.amount
          target.consumedExpenses += share.amount
        }
      }
    } else {
      const sender = map.get(entry.from)
      const receiver = map.get(entry.to)
      if (sender) sender.paid += entry.amount
      if (receiver) receiver.consumed += entry.amount
    }
  }

  const result = [...map.values()]
  for (const balance of result) balance.net = balance.paid - balance.consumed
  return result
}

export function totalSpent(entries: Entry[]): number {
  return entries.reduce((total, entry) => (entry.kind === 'expense' ? total + entry.amount : total), 0)
}
