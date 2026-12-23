import type { D1Database } from '@cloudflare/workers-types'
import { computeBalances, totalSpent } from '../shared/balances'
import type { GroupState, Member } from '../shared/contract'
import { simplifyDebts } from '../shared/settle'
import { avatarUrl, linkAvatars } from './avatars'
import { loadAll } from './db'
import { findGroupAvatar } from './groups'
import type { Viewer } from './permissions'

function priorityMap(members: Member[]): Map<string, string> {
  return new Map(members.flatMap((member): [string, string][] => (member.priorityReceiverId ? [[member.id, member.priorityReceiverId]] : [])))
}

export async function buildState(db: D1Database, groupName: string, viewer: Viewer | undefined, groupId: string): Promise<GroupState> {
  const [{ members: stored, entries }, photo] = await Promise.all([loadAll(db, groupId, viewer), findGroupAvatar(db, groupId)])
  const members = viewer ? await linkAvatars('members', stored) : stored
  const avatar = viewer && photo ? await avatarUrl('groups', groupId, photo) : photo
  const balances = computeBalances(members, entries)
  return {
    groupId,
    groupName,
    ...(avatar ? { groupAvatar: avatar } : {}),
    currency: 'BRL',
    members,
    entries,
    balances,
    settlements: simplifyDebts(balances, priorityMap(members)),
    totalSpent: totalSpent(entries),
  }
}
