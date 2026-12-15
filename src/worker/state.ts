import type { D1Database } from '@cloudflare/workers-types'
import { computeBalances, totalSpent } from '../shared/balances'
import type { GroupState, Member } from '../shared/contract'
import { simplifyDebts } from '../shared/settle'
import { loadAll } from './db'
import type { Viewer } from './permissions'

function priorityMap(members: Member[]): Map<string, string> {
  return new Map(members.flatMap((member): [string, string][] => (member.priorityReceiverId ? [[member.id, member.priorityReceiverId]] : [])))
}

export async function buildState(db: D1Database, groupName: string, viewer: Viewer | undefined, groupId: string): Promise<GroupState> {
  const { members, entries } = await loadAll(db, groupId, viewer)
  const balances = computeBalances(members, entries)
  return {
    groupId,
    groupName,
    currency: 'BRL',
    members,
    entries,
    balances,
    settlements: simplifyDebts(balances, priorityMap(members)),
    totalSpent: totalSpent(entries),
  }
}
