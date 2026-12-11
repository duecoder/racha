import type { Entry, MemberBalance, Transfer } from './contract'

function byAmountThenId(a: { id: string; amount: number }, b: { id: string; amount: number }): number {
  if (b.amount !== a.amount) return b.amount - a.amount
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function simplifyDebts(
  balances: Pick<MemberBalance, 'memberId' | 'net'>[],
  priorities: ReadonlyMap<string, string> = new Map(),
): Transfer[] {
  const creditors = balances
    .filter((balance) => balance.net > 0)
    .map((balance) => ({ id: balance.memberId, amount: balance.net }))
    .sort(byAmountThenId)
  const debtors = balances
    .filter((balance) => balance.net < 0)
    .map((balance) => ({ id: balance.memberId, amount: -balance.net }))
    .sort(byAmountThenId)

  const transfers: Transfer[] = []

  for (const debtor of [...debtors].sort(byAmountThenId)) {
    const target = creditors.find((creditor) => creditor.id === priorities.get(debtor.id))
    if (!target || target.amount === 0) continue
    const amount = Math.min(target.amount, debtor.amount)
    transfers.push({ from: debtor.id, to: target.id, amount })
    target.amount -= amount
    debtor.amount -= amount
  }
  for (const list of [creditors, debtors]) {
    for (let index = list.length - 1; index >= 0; index--) if (list[index]!.amount === 0) list.splice(index, 1)
  }

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(byAmountThenId)
    debtors.sort(byAmountThenId)
    const creditor = creditors[0]!
    const debtor = debtors[0]!
    const amount = Math.min(creditor.amount, debtor.amount)
    transfers.push({ from: debtor.id, to: creditor.id, amount })
    creditor.amount -= amount
    debtor.amount -= amount
    if (creditor.amount === 0) creditors.shift()
    if (debtor.amount === 0) debtors.shift()
  }
  return transfers
}

export type EntryImpact = { kind: 'lent' | 'borrowed' | 'none'; amount: number }

export function entryImpact(entry: Entry, meId: string): EntryImpact {
  if (entry.kind === 'payment') {
    if (entry.from === meId) return { kind: 'lent', amount: entry.amount }
    if (entry.to === meId) return { kind: 'borrowed', amount: entry.amount }
    return { kind: 'none', amount: 0 }
  }

  const myShare = entry.shares.find((share) => share.memberId === meId)?.amount ?? 0
  if (entry.paidBy === meId) {
    const lent = entry.amount - myShare
    return lent > 0 ? { kind: 'lent', amount: lent } : { kind: 'none', amount: 0 }
  }
  return myShare > 0 ? { kind: 'borrowed', amount: myShare } : { kind: 'none', amount: 0 }
}
