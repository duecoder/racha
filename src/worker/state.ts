import type { D1Database } from '@cloudflare/workers-types'
import { computeBalances, totalSpent } from '../shared/balances'
import type { GroupState } from '../shared/contract'
import { simplifyDebts } from '../shared/settle'
import { loadAll } from './db'

export async function buildState(db: D1Database, groupName: string): Promise<GroupState> {
  const { members, entries } = await loadAll(db)
  const balances = computeBalances(members, entries)
  return {
    groupName,
    currency: 'BRL',
    members,
    entries,
    balances,
    settlements: simplifyDebts(balances),
    totalSpent: totalSpent(entries),
  }
}
