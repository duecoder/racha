import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { isCategory } from '../shared/categories'
import { LEGACY_GROUP_ID } from '../shared/contract'
import type { Entry, EntryItem, Member, Share } from '../shared/contract'
import { canEditEntry, canEditMember } from './permissions'
import type { EntryOwnership, MemberOwnership, Viewer } from './permissions'

type MemberRow = { id: string; name: string; avatar: string | null; pix_key?: string | null; priority_receiver_id: string | null; user_id: string | null; role: string }

type EntryRow = {
  id: string
  kind: 'expense' | 'payment'
  description: string | null
  amount: number
  paid_by: string | null
  from_id: string | null
  to_id: string | null
  split_mode: 'equal' | 'exact' | null
  service_fee: number | null
  discount: number | null
  category: string | null
  date: string
  created_at: string
  updated_at: string
  has_receipt: number
  created_by_user: string | null
}

type ShareRow = { entry_id: string; member_id: string; amount: number; weight: number | null }

type ItemRow = { id: string; entry_id: string; name: string; amount: number }

type ItemShareRow = { item_id: string; member_id: string }

function resolveSplitMode(mode: 'equal' | 'exact' | null, shares: Share[], hasItems: boolean): 'equal' | 'exact' | 'weights' | 'items' {
  if (hasItems) return 'items'
  if (mode === 'exact' && shares.some((share) => share.weight !== undefined)) return 'weights'
  return mode ?? 'equal'
}

export function nameKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

export function memberKey(groupId: string, name: string): string {
  return groupId === LEGACY_GROUP_ID ? nameKey(name) : `${groupId}:${nameKey(name)}`
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
}

export async function countMembers(db: D1Database, groupId: string): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE group_id = ?').bind(groupId).first<{ n: number }>()
  return row?.n ?? 0
}

export async function countEntries(db: D1Database, groupId: string): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM entries WHERE group_id = ? AND deleted_at IS NULL').bind(groupId).first<{ n: number }>()
  return row?.n ?? 0
}

export async function countTotals(db: D1Database): Promise<{ groups: number; members: number; entries: number }> {
  const row = await db
    .prepare('SELECT (SELECT COUNT(*) FROM groups WHERE deleted_at IS NULL) AS groups, (SELECT COUNT(*) FROM members) AS members, (SELECT COUNT(*) FROM entries WHERE deleted_at IS NULL) AS entries')
    .first<{ groups: number; members: number; entries: number }>()
  return { groups: row?.groups ?? 0, members: row?.members ?? 0, entries: row?.entries ?? 0 }
}

export async function insertMember(db: D1Database, groupId: string, member: Member, createdAt: string): Promise<void> {
  await db
    .prepare('INSERT INTO members (id, name, name_key, created_at, group_id) VALUES (?, ?, ?, ?, ?)')
    .bind(member.id, member.name, memberKey(groupId, member.name), createdAt, groupId)
    .run()
}

export async function renameMember(db: D1Database, groupId: string, id: string, name: string): Promise<boolean> {
  const result = await db
    .prepare('UPDATE members SET name = ?, name_key = ? WHERE id = ? AND group_id = ?')
    .bind(name, memberKey(groupId, name), id, groupId)
    .run()
  return result.meta.changes > 0
}

export async function setAvatar(db: D1Database, groupId: string, id: string, avatar: string | null): Promise<boolean> {
  const results = await db.batch([
    db.prepare('UPDATE members SET avatar = ? WHERE id = ? AND group_id = ?').bind(avatar, id, groupId),
    db.prepare('UPDATE users SET avatar = ? WHERE id = (SELECT user_id FROM members WHERE id = ? AND group_id = ?)').bind(avatar, id, groupId),
  ])
  return (results[0]?.meta.changes ?? 0) > 0
}

export async function touchPresence(db: D1Database, groupId: string, memberId: string | null, now: number, windowSeconds: number): Promise<string[]> {
  const statements = [
    ...(memberId ? [db.prepare('UPDATE members SET last_seen = ? WHERE id = ? AND group_id = ?').bind(now, memberId, groupId)] : []),
    db.prepare('SELECT id FROM members WHERE group_id = ? AND last_seen >= ? ORDER BY created_at, id').bind(groupId, now - windowSeconds),
  ]
  const results = await db.batch(statements)
  return (results[results.length - 1]!.results as { id: string }[]).map((row) => row.id)
}

export async function findEntryOwnership(db: D1Database, groupId: string, id: string): Promise<(EntryOwnership & { created_at: string }) | null> {
  return db
    .prepare('SELECT kind, created_by_user, paid_by, from_id, created_at FROM entries WHERE id = ? AND group_id = ? AND deleted_at IS NULL')
    .bind(id, groupId)
    .first<EntryOwnership & { created_at: string }>()
}

export async function findMemberOwnership(db: D1Database, groupId: string, id: string): Promise<MemberOwnership | null> {
  return db.prepare('SELECT user_id FROM members WHERE id = ? AND group_id = ?').bind(id, groupId).first<MemberOwnership>()
}

export async function saveReceipt(db: D1Database, entryId: string, image: string, now: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO entry_receipts (entry_id, image, created_at) VALUES (?, ?, ?)
       ON CONFLICT(entry_id) DO UPDATE SET image = excluded.image, created_at = excluded.created_at`,
    )
    .bind(entryId, image, now)
    .run()
}

export async function findReceipt(db: D1Database, groupId: string, entryId: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT r.image FROM entry_receipts r JOIN entries e ON e.id = r.entry_id WHERE r.entry_id = ? AND e.group_id = ? AND e.deleted_at IS NULL')
    .bind(entryId, groupId)
    .first<{ image: string }>()
  return row?.image ?? null
}

export async function removeReceipt(db: D1Database, entryId: string): Promise<void> {
  await db.prepare('DELETE FROM entry_receipts WHERE entry_id = ?').bind(entryId).run()
}

export async function setPriorityReceiver(db: D1Database, groupId: string, id: string, receiverId: string | null): Promise<boolean> {
  const result = await db.prepare('UPDATE members SET priority_receiver_id = ? WHERE id = ? AND group_id = ?').bind(receiverId, id, groupId).run()
  return result.meta.changes > 0
}

export async function existingMemberIds(db: D1Database, groupId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const placeholders = ids.map(() => '?').join(',')
  const { results } = await db
    .prepare(`SELECT id FROM members WHERE group_id = ? AND id IN (${placeholders})`)
    .bind(groupId, ...ids)
    .all<{ id: string }>()
  return new Set(results.map((row) => row.id))
}

function shareStatements(db: D1Database, entry: Entry): D1PreparedStatement[] {
  if (entry.kind !== 'expense') return []
  return entry.shares.map((share) =>
    db
      .prepare('INSERT INTO entry_shares (entry_id, member_id, amount, weight) VALUES (?, ?, ?, ?)')
      .bind(entry.id, share.memberId, share.amount, share.weight ?? null),
  )
}

function itemStatements(db: D1Database, entry: Entry): D1PreparedStatement[] {
  if (entry.kind !== 'expense' || !entry.items || entry.items.length === 0) return []
  const payload = JSON.stringify(entry.items)
  return [
    db
      .prepare(
        `INSERT INTO entry_items (id, entry_id, name, amount, position)
         SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.name'), json_extract(value, '$.amount'), CAST(key AS INTEGER)
         FROM json_each(?)`,
      )
      .bind(entry.id, payload),
    db
      .prepare(
        `INSERT INTO entry_item_shares (item_id, member_id)
         SELECT json_extract(i.value, '$.id'), m.value
         FROM json_each(?) i, json_each(json_extract(i.value, '$.memberIds')) m`,
      )
      .bind(payload),
  ]
}

function clearItemStatements(db: D1Database, entryId: string): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM entry_item_shares WHERE item_id IN (SELECT id FROM entry_items WHERE entry_id = ?)').bind(entryId),
    db.prepare('DELETE FROM entry_items WHERE entry_id = ?').bind(entryId),
  ]
}

function storedMode(entry: Entry): 'equal' | 'exact' | null {
  if (entry.kind !== 'expense') return null
  return entry.splitMode === 'equal' ? 'equal' : 'exact'
}

function entryValues(entry: Entry) {
  return entry.kind === 'expense'
    ? [entry.description, entry.amount, entry.paidBy, null, null, storedMode(entry), entry.date, entry.serviceFee ?? null, entry.discount ?? null, entry.category ?? null]
    : [null, entry.amount, null, entry.from, entry.to, null, entry.date, null, null, null]
}

export function entryStatements(db: D1Database, groupId: string, entry: Entry, createdBy: string | null): D1PreparedStatement[] {
  const insert = db
    .prepare(
      `INSERT INTO entries (id, kind, description, amount, paid_by, from_id, to_id, split_mode, date, service_fee, discount, category, created_at, updated_at, created_by_user, group_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(entry.id, entry.kind, ...entryValues(entry), entry.createdAt, entry.updatedAt, createdBy, groupId)
  return [insert, ...shareStatements(db, entry), ...itemStatements(db, entry)]
}

export async function insertEntry(db: D1Database, groupId: string, entry: Entry, createdBy: string | null = null): Promise<void> {
  await db.batch(entryStatements(db, groupId, entry, createdBy))
}

export async function replaceEntry(db: D1Database, groupId: string, entry: Entry): Promise<void> {
  const update = db
    .prepare(
      `UPDATE entries SET kind = ?, description = ?, amount = ?, paid_by = ?, from_id = ?, to_id = ?,
       split_mode = ?, date = ?, service_fee = ?, discount = ?, category = ?, updated_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL`,
    )
    .bind(entry.kind, ...entryValues(entry), entry.updatedAt, entry.id, groupId)
  const clear = db.prepare('DELETE FROM entry_shares WHERE entry_id = ?').bind(entry.id)
  await db.batch([update, clear, ...clearItemStatements(db, entry.id), ...shareStatements(db, entry), ...itemStatements(db, entry)])
}

export async function deleteEntry(db: D1Database, groupId: string, id: string, nowIso: string): Promise<boolean> {
  const result = await db
    .prepare('UPDATE entries SET deleted_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL')
    .bind(nowIso, id, groupId)
    .run()
  return result.meta.changes > 0
}

export async function loadAll(db: D1Database, groupId: string, viewer?: Viewer): Promise<{ members: Member[]; entries: Entry[] }> {
  const [membersResult, entriesResult, sharesResult, itemsResult, itemSharesResult] = await db.batch([
    db.prepare(
      `SELECT m.id, m.name, COALESCE(u.avatar, m.avatar) AS avatar, u.pix_key, m.priority_receiver_id, m.user_id, m.role
       FROM members m LEFT JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.created_at, m.id`,
    ).bind(groupId),
    db.prepare(
      `SELECT entries.*, EXISTS(SELECT 1 FROM entry_receipts r WHERE r.entry_id = entries.id) AS has_receipt
       FROM entries WHERE group_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC, id DESC`,
    ).bind(groupId),
    db.prepare(
      'SELECT s.entry_id, s.member_id, s.amount, s.weight FROM entry_shares s JOIN entries e ON e.id = s.entry_id WHERE e.group_id = ? AND e.deleted_at IS NULL ORDER BY s.member_id',
    ).bind(groupId),
    db.prepare(
      'SELECT i.id, i.entry_id, i.name, i.amount FROM entry_items i JOIN entries e ON e.id = i.entry_id WHERE e.group_id = ? AND e.deleted_at IS NULL ORDER BY i.entry_id, i.position',
    ).bind(groupId),
    db.prepare(
      `SELECT s.item_id, s.member_id FROM entry_item_shares s JOIN entry_items i ON i.id = s.item_id JOIN entries e ON e.id = i.entry_id
       WHERE e.group_id = ? AND e.deleted_at IS NULL ORDER BY s.member_id`,
    ).bind(groupId),
  ])

  const members = (membersResult!.results as MemberRow[]).map(
    (row): Member => ({
      id: row.id,
      name: row.name,
      ...(row.avatar ? { avatar: row.avatar } : {}),
      ...(viewer && row.pix_key ? { pix: row.pix_key } : {}),
      ...(row.priority_receiver_id ? { priorityReceiverId: row.priority_receiver_id } : {}),
      ...(row.user_id ? { claimed: true as const } : {}),
      ...(row.role === 'owner' ? { owner: true as const } : {}),
      ...(viewer ? { canEdit: canEditMember(row, viewer) } : {}),
    }),
  )

  const sharesByEntry = new Map<string, Share[]>()
  for (const row of sharesResult!.results as ShareRow[]) {
    const list = sharesByEntry.get(row.entry_id) ?? []
    list.push(row.weight === null ? { memberId: row.member_id, amount: row.amount } : { memberId: row.member_id, amount: row.amount, weight: row.weight })
    sharesByEntry.set(row.entry_id, list)
  }

  const membersByItem = new Map<string, string[]>()
  for (const row of itemSharesResult!.results as ItemShareRow[]) {
    const list = membersByItem.get(row.item_id) ?? []
    list.push(row.member_id)
    membersByItem.set(row.item_id, list)
  }
  const itemsByEntry = new Map<string, EntryItem[]>()
  for (const row of itemsResult!.results as ItemRow[]) {
    const list = itemsByEntry.get(row.entry_id) ?? []
    list.push({ id: row.id, name: row.name, amount: row.amount, memberIds: membersByItem.get(row.id) ?? [] })
    itemsByEntry.set(row.entry_id, list)
  }

  const memberByUser = new Map<string, string>()
  for (const row of membersResult!.results as MemberRow[]) {
    if (row.user_id) memberByUser.set(row.user_id, row.id)
  }

  const entries = (entriesResult!.results as EntryRow[]).map((row): Entry => {
    const creator = row.created_by_user ? memberByUser.get(row.created_by_user) : undefined
    const permission = {
      ...(viewer ? { canEdit: canEditEntry(row, viewer) } : {}),
      ...(creator ? { createdBy: creator } : {}),
    }
    if (row.kind === 'payment') {
      return {
        id: row.id,
        kind: 'payment',
        amount: row.amount,
        from: row.from_id ?? '',
        to: row.to_id ?? '',
        date: row.date,
        ...(row.has_receipt ? { hasReceipt: true as const } : {}),
        ...permission,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    }
    const shares = sharesByEntry.get(row.id) ?? []
    const items = itemsByEntry.get(row.id)
    return {
      id: row.id,
      kind: 'expense',
      description: row.description ?? '',
      amount: row.amount,
      paidBy: row.paid_by ?? '',
      date: row.date,
      ...(isCategory(row.category) ? { category: row.category } : {}),
      splitMode: resolveSplitMode(row.split_mode, shares, items !== undefined),
      shares,
      ...(items ? { items, serviceFee: row.service_fee ?? 0, discount: row.discount ?? 0 } : {}),
      ...(row.has_receipt ? { hasReceipt: true as const } : {}),
      ...permission,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  })

  return { members, entries }
}
