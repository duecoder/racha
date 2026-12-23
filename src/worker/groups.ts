import type { D1Database } from '@cloudflare/workers-types'
import { LIMITS } from '../shared/contract'
import type { GroupSummary, InviteInfo } from '../shared/contract'
import { linkAvatars } from './avatars'
import { isUniqueViolation, memberKey, nameKey } from './db'

export type GroupRow = { id: string; name: string; currency: string; archived_at: string | null }

export type MembershipRow = { id: string; role: string }

export type InviteTarget = GroupRow & { invite_id: string }

export async function findGroup(db: D1Database, id: string): Promise<GroupRow | null> {
  return db.prepare('SELECT id, name, currency, archived_at FROM groups WHERE id = ? AND deleted_at IS NULL').bind(id).first<GroupRow>()
}

export async function findMembership(db: D1Database, groupId: string, userId: string): Promise<MembershipRow | null> {
  return db.prepare('SELECT id, role FROM members WHERE group_id = ? AND user_id = ?').bind(groupId, userId).first<MembershipRow>()
}

export async function countUserGroups(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? AND g.deleted_at IS NULL').bind(userId).first<{ n: number }>()
  return row?.n ?? 0
}

export async function countRecentGroups(db: D1Database, userId: string, sinceIso: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM groups WHERE created_by_user = ? AND created_at > ?')
    .bind(userId, sinceIso)
    .first<{ n: number }>()
  return row?.n ?? 0
}

export async function listGroups(db: D1Database, userId: string): Promise<GroupSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, g.avatar, m.role, g.archived_at,
        (SELECT COUNT(*) FROM members x WHERE x.group_id = g.id) AS members,
        COALESCE((SELECT SUM(e.amount) FROM entries e WHERE e.group_id = g.id AND e.deleted_at IS NULL AND ((e.kind = 'expense' AND e.paid_by = m.id) OR (e.kind = 'payment' AND e.from_id = m.id))), 0)
        - COALESCE((SELECT SUM(s.amount) FROM entry_shares s JOIN entries e ON e.id = s.entry_id WHERE e.group_id = g.id AND e.deleted_at IS NULL AND s.member_id = m.id), 0)
        - COALESCE((SELECT SUM(e.amount) FROM entries e WHERE e.group_id = g.id AND e.deleted_at IS NULL AND e.kind = 'payment' AND e.to_id = m.id), 0) AS balance
       FROM members m JOIN groups g ON g.id = m.group_id
       WHERE m.user_id = ? AND g.deleted_at IS NULL
       ORDER BY g.archived_at IS NOT NULL, g.created_at, g.id`,
    )
    .bind(userId)
    .all<{ id: string; name: string; avatar: string | null; role: string; archived_at: string | null; members: number; balance: number }>()
  const groups = results.map((row): GroupSummary => ({
    id: row.id,
    name: row.name,
    currency: 'BRL',
    role: row.role === 'owner' ? 'owner' : 'member',
    members: row.members,
    balance: row.balance,
    archived: row.archived_at !== null,
    ...(row.avatar ? { avatar: row.avatar } : {}),
  }))
  return linkAvatars('groups', groups)
}

export async function createGroup(db: D1Database, userId: string, name: string, memberName: string, nowIso: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.batch([
    db.prepare('INSERT INTO groups (id, name, currency, created_by_user, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, name, 'BRL', userId, nowIso),
    db
      .prepare("INSERT INTO members (id, name, name_key, created_at, user_id, group_id, role) VALUES (?, ?, ?, ?, ?, ?, 'owner')")
      .bind(crypto.randomUUID(), memberName, memberKey(id, memberName), nowIso, userId, id),
  ])
  return id
}

export async function renameGroup(db: D1Database, id: string, name: string): Promise<void> {
  await db.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, id).run()
}

export async function setGroupAvatar(db: D1Database, id: string, avatar: string | null): Promise<void> {
  await db.prepare('UPDATE groups SET avatar = ? WHERE id = ?').bind(avatar, id).run()
}

export async function findGroupAvatar(db: D1Database, id: string): Promise<string | null> {
  const row = await db.prepare('SELECT avatar FROM groups WHERE id = ?').bind(id).first<{ avatar: string | null }>()
  return row?.avatar ?? null
}

export async function setArchived(db: D1Database, id: string, archivedAt: string | null): Promise<void> {
  await db.prepare('UPDATE groups SET archived_at = ? WHERE id = ?').bind(archivedAt, id).run()
}

export async function createInvite(
  db: D1Database,
  groupId: string,
  userId: string,
  tokenHash: string,
  nowIso: string,
  label: string | null,
  sealed: string | null,
): Promise<InviteInfo | 'limit'> {
  const id = crypto.randomUUID()
  const result = await db
    .prepare(
      `INSERT INTO group_invites (id, group_id, token_hash, created_by_user, created_at, label, token_sealed)
       SELECT ?1, ?2, ?3, ?4, ?5, ?7, ?8 WHERE (SELECT COUNT(*) FROM group_invites WHERE group_id = ?2 AND revoked_at IS NULL) < ?6`,
    )
        .bind(id, groupId, tokenHash, userId, nowIso, LIMITS.maxActiveInvites, label, sealed)
    .run()
  return result.meta.changes > 0 ? { id, createdAt: nowIso, ...(label ? { label } : {}), ...(sealed ? { copyable: true as const } : {}) } : 'limit'
}

export async function listInvites(db: D1Database, groupId: string): Promise<InviteInfo[]> {
  const { results } = await db
    .prepare('SELECT id, created_at, label, token_sealed IS NOT NULL AS copyable FROM group_invites WHERE group_id = ? AND revoked_at IS NULL ORDER BY created_at DESC, id')
    .bind(groupId)
    .all<{ id: string; created_at: string; label: string | null; copyable: number }>()
  return results.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    ...(row.label ? { label: row.label } : {}),
    ...(row.copyable ? { copyable: true as const } : {}),
  }))
}

export async function findInviteSealed(db: D1Database, groupId: string, id: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT token_sealed FROM group_invites WHERE id = ? AND group_id = ? AND revoked_at IS NULL')
    .bind(id, groupId)
    .first<{ token_sealed: string | null }>()
  return row?.token_sealed ?? null
}

export async function revokeInvite(db: D1Database, groupId: string, id: string, nowIso: string): Promise<boolean> {
  const result = await db
    .prepare('UPDATE group_invites SET revoked_at = ? WHERE id = ? AND group_id = ? AND revoked_at IS NULL')
    .bind(nowIso, id, groupId)
    .run()
  return result.meta.changes > 0
}

export async function findInviteGroup(db: D1Database, tokenHash: string): Promise<InviteTarget | null> {
  return db
    .prepare(
      `SELECT g.id, g.name, g.currency, g.archived_at, i.id AS invite_id
       FROM group_invites i JOIN groups g ON g.id = i.group_id WHERE i.token_hash = ? AND i.revoked_at IS NULL AND g.deleted_at IS NULL`,
    )
    .bind(tokenHash)
    .first<InviteTarget>()
}

export async function unclaimedMembers(db: D1Database, groupId: string): Promise<{ id: string; name: string; avatar?: string }[]> {
  const { results } = await db
    .prepare('SELECT id, name, avatar FROM members WHERE group_id = ? AND user_id IS NULL ORDER BY created_at, id')
    .bind(groupId)
    .all<{ id: string; name: string; avatar: string | null }>()
  return linkAvatars('members', results.map((row) => ({ id: row.id, name: row.name, ...(row.avatar ? { avatar: row.avatar } : {}) })))
}

export type ClaimResult = 'ok' | 'missing' | 'taken' | 'has_member'

export async function claimMember(db: D1Database, groupId: string, userId: string, memberId: string): Promise<ClaimResult> {
  try {
    const result = await db
      .prepare(
        `UPDATE members SET user_id = ?1 WHERE id = ?2 AND group_id = ?3 AND user_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM members WHERE group_id = ?3 AND user_id = ?1)`,
      )
      .bind(userId, memberId, groupId)
      .run()
    if (result.meta.changes > 0) {
      await db
        .prepare(
          `UPDATE users SET avatar = (SELECT avatar FROM members WHERE id = ?2)
           WHERE id = ?1 AND (SELECT avatar FROM members WHERE id = ?2) IS NOT NULL
             AND (avatar IS NULL OR avatar IS avatar_google)`,
        )
        .bind(userId, memberId)
        .run()
      return 'ok'
    }
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    return 'has_member'
  }
  const row = await db
    .prepare('SELECT user_id FROM members WHERE id = ? AND group_id = ?')
    .bind(memberId, groupId)
    .first<{ user_id: string | null }>()
  if (!row) return 'missing'
  return row.user_id === null ? 'has_member' : 'taken'
}

export async function uniqueMemberName(db: D1Database, groupId: string, name: string): Promise<string> {
  const { results } = await db.prepare('SELECT name FROM members WHERE group_id = ?').bind(groupId).all<{ name: string }>()
  const taken = new Set(results.map((row) => nameKey(row.name)))
  if (!taken.has(nameKey(name))) return name
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`
    const candidate = `${name.slice(0, LIMITS.nameMax - suffix.length).trimEnd()}${suffix}`
    if (!taken.has(nameKey(candidate))) return candidate
  }
}

export async function createJoinedMember(
  db: D1Database,
  groupId: string,
  userId: string,
  name: string,
  nowIso: string,
): Promise<string | 'has_member' | 'full'> {
  const id = crypto.randomUUID()
  try {
    const result = await db
      .prepare(
        `INSERT INTO members (id, name, name_key, created_at, user_id, group_id)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE NOT EXISTS (SELECT 1 FROM members WHERE group_id = ?6 AND user_id = ?5)
           AND (SELECT COUNT(*) FROM members WHERE group_id = ?6) < ?7`,
      )
      .bind(id, name, memberKey(groupId, name), nowIso, userId, groupId, LIMITS.maxMembers)
      .run()
    if (result.meta.changes > 0) return id
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    if (/user_id/.test(error instanceof Error ? error.message : '')) return 'has_member'
    throw error
  }
  const exists = await findMembership(db, groupId, userId)
  return exists ? 'has_member' : 'full'
}

export async function findGroupMember(
  db: D1Database,
  groupId: string,
  id: string,
): Promise<{ id: string; role: string; user_id: string | null } | null> {
  return db.prepare('SELECT id, role, user_id FROM members WHERE id = ? AND group_id = ?').bind(id, groupId).first()
}

export async function setMemberRole(db: D1Database, groupId: string, id: string, role: 'owner' | 'member'): Promise<void> {
  await db.prepare('UPDATE members SET role = ? WHERE id = ? AND group_id = ?').bind(role, id, groupId).run()
}

export async function countOwners(db: D1Database, groupId: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM members WHERE group_id = ? AND role = 'owner'").bind(groupId).first<{ n: number }>()
  return row?.n ?? 0
}

export async function removeMember(db: D1Database, groupId: string, id: string): Promise<boolean> {
  const results = await db.batch([
    db
      .prepare(
        `UPDATE members SET priority_receiver_id = NULL WHERE priority_receiver_id = ?1 AND group_id = ?2
         AND NOT EXISTS (SELECT 1 FROM entries WHERE paid_by = ?1 OR from_id = ?1 OR to_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM entry_shares WHERE member_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM entry_item_shares WHERE member_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM shopping_purchases WHERE member_id = ?1)`,
      )
      .bind(id, groupId),
    db
      .prepare(
        `DELETE FROM shopping_item_assignees WHERE member_id = ?1
         AND NOT EXISTS (SELECT 1 FROM entries WHERE paid_by = ?1 OR from_id = ?1 OR to_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM entry_shares WHERE member_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM entry_item_shares WHERE member_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM shopping_purchases WHERE member_id = ?1)`,
      )
      .bind(id),
    db
      .prepare(
        `DELETE FROM members WHERE id = ?1 AND group_id = ?2
         AND NOT EXISTS (SELECT 1 FROM entries WHERE paid_by = ?1 OR from_id = ?1 OR to_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM entry_shares WHERE member_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM entry_item_shares WHERE member_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM shopping_purchases WHERE member_id = ?1)`,
      )
      .bind(id, groupId),
  ])
  return (results[2]?.meta.changes ?? 0) > 0
}

export async function listAllGroups(db: D1Database): Promise<{ id: string; name: string; archived: boolean; members: number; entries: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, g.archived_at,
        (SELECT COUNT(*) FROM members WHERE group_id = g.id) AS members,
        (SELECT COUNT(*) FROM entries WHERE group_id = g.id AND deleted_at IS NULL) AS entries
       FROM groups g WHERE g.deleted_at IS NULL ORDER BY g.created_at, g.id`,
    )
    .all<{ id: string; name: string; archived_at: string | null; members: number; entries: number }>()
  return results.map((row) => ({ id: row.id, name: row.name, archived: row.archived_at !== null, members: row.members, entries: row.entries }))
}

export async function deleteGroup(db: D1Database, groupId: string, nowIso: string): Promise<boolean> {
  const result = await db.prepare('UPDATE groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(nowIso, groupId).run()
  return result.meta.changes > 0
}

export async function restoreGroup(db: D1Database, groupId: string): Promise<boolean> {
  const result = await db.prepare('UPDATE groups SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL').bind(groupId).run()
  return result.meta.changes > 0
}

export async function ensureGroup(db: D1Database, id: string, name: string, nowIso: string): Promise<void> {
  await db.prepare('INSERT OR IGNORE INTO groups (id, name, currency, created_at) VALUES (?, ?, ?, ?)').bind(id, name, 'BRL', nowIso).run()
}

export const SEED_GROUP_ID = 'seed'
