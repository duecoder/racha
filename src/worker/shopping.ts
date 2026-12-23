import type { D1Database } from '@cloudflare/workers-types'
import { LIMITS } from '../shared/contract'
import type { Entry, ShoppingEvent, ShoppingItem, ShoppingList, ShoppingPurchase, ShoppingState } from '../shared/contract'
import { categoryOf, unitOf } from '../shared/shopping'
import type { ShoppingItemState } from '../shared/shopping'
import type { ShoppingTemplate } from '../shared/shoppingTemplates'
import { entryStatements, isUniqueViolation } from './db'
import { canEditPurchase } from './permissions'
import type { Viewer } from './permissions'

type EventRow = {
  id: string
  name: string
  location: string | null
  start_date: string | null
  end_date: string | null
  budget_cents: number | null
  template_key: string | null
  created_at: string
  archived_at: string | null
}

type ListRow = {
  id: string
  event_id: string | null
  name: string
  description: string | null
  due_date: string | null
  template_key: string | null
  created_at: string
  archived_at: string | null
}

type ItemRow = {
  id: string
  list_id: string
  name: string
  category: string
  quantity_milli: number | null
  unit: string
  notes: string | null
  optional: number
  state: string
  sort_order: number
}

type PurchaseRow = {
  id: string
  item_id: string
  member_id: string
  quantity_milli: number | null
  total_cents: number | null
  created_by_user: string | null
  created_at: string
  billed?: number
}

const EVENT_COLUMNS = 'id, name, location, start_date, end_date, budget_cents, template_key, created_at, archived_at'
const LIST_READ_ONLY = '(l.archived_at IS NOT NULL OR EXISTS (SELECT 1 FROM shopping_events v WHERE v.id = l.event_id AND v.archived_at IS NOT NULL AND v.deleted_at IS NULL))'
const LIST_COLUMNS = 'id, event_id, name, description, due_date, template_key, created_at, archived_at'

function eventOf(row: EventRow): ShoppingEvent {
  return {
    id: row.id,
    name: row.name,
    ...(row.location ? { location: row.location } : {}),
    ...(row.start_date ? { startDate: row.start_date } : {}),
    ...(row.end_date ? { endDate: row.end_date } : {}),
    ...(row.budget_cents !== null ? { budget: row.budget_cents } : {}),
    ...(row.template_key ? { templateKey: row.template_key } : {}),
    archived: row.archived_at !== null,
    createdAt: row.created_at,
  }
}

function listOf(row: ListRow): ShoppingList {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    ...(row.description ? { description: row.description } : {}),
    ...(row.due_date ? { dueDate: row.due_date } : {}),
    ...(row.template_key ? { templateKey: row.template_key } : {}),
    archived: row.archived_at !== null,
    createdAt: row.created_at,
  }
}

function itemOf(row: ItemRow, assigneeIds: string[]): ShoppingItem {
  return {
    id: row.id,
    listId: row.list_id,
    name: row.name,
    category: categoryOf(row.category).id,
    quantity: row.quantity_milli,
    unit: unitOf(row.unit).id,
    ...(row.notes ? { notes: row.notes } : {}),
    optional: row.optional === 1,
    state: row.state as ShoppingItemState,
    assigneeIds,
    sortOrder: row.sort_order,
  }
}

function purchaseOf(row: PurchaseRow, viewer: Viewer | undefined, isOwner: boolean): ShoppingPurchase {
  return {
    id: row.id,
    itemId: row.item_id,
    memberId: row.member_id,
    quantity: row.quantity_milli,
    total: row.total_cents,
    createdAt: row.created_at,
    billed: row.billed === 1,
    canEdit: viewer ? canEditPurchase({ created_by_user: row.created_by_user, member_id: row.member_id }, viewer, isOwner) : false,
  }
}

export async function loadShoppingState(db: D1Database, groupId: string, viewer: Viewer | undefined, isOwner: boolean): Promise<ShoppingState> {
  const [events, lists, items, assignees, purchases] = await db.batch([
    db.prepare(`SELECT ${EVENT_COLUMNS} FROM shopping_events WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid`).bind(groupId),
    db.prepare(`SELECT ${LIST_COLUMNS} FROM shopping_lists WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid`).bind(groupId),
    db
      .prepare(
        `SELECT i.id, i.list_id, i.name, i.category, i.quantity_milli, i.unit, i.notes, i.optional, i.state, i.sort_order
         FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id
         WHERE i.group_id = ? AND i.deleted_at IS NULL AND l.deleted_at IS NULL ORDER BY i.list_id, i.sort_order, i.rowid`,
      )
      .bind(groupId),
    db
      .prepare(
        `SELECT a.item_id, a.member_id FROM shopping_item_assignees a JOIN shopping_items i ON i.id = a.item_id
         WHERE i.group_id = ? AND i.deleted_at IS NULL ORDER BY a.assigned_at, a.rowid`,
      )
      .bind(groupId),
    db
      .prepare(
        `SELECT p.id, p.item_id, p.member_id, p.quantity_milli, p.total_cents, p.created_by_user, p.created_at, EXISTS(SELECT 1 FROM entries e WHERE e.id = p.entry_id AND e.deleted_at IS NULL) AS billed
         FROM shopping_purchases p JOIN shopping_items i ON i.id = p.item_id JOIN shopping_lists l ON l.id = i.list_id
         WHERE p.group_id = ? AND p.deleted_at IS NULL AND i.deleted_at IS NULL AND l.deleted_at IS NULL ORDER BY p.created_at, p.rowid`,
      )
      .bind(groupId),
  ])
  const byItem = new Map<string, string[]>()
  for (const row of (assignees?.results ?? []) as { item_id: string; member_id: string }[]) {
    byItem.set(row.item_id, [...(byItem.get(row.item_id) ?? []), row.member_id])
  }
  return {
    events: ((events?.results ?? []) as EventRow[]).map(eventOf),
    lists: ((lists?.results ?? []) as ListRow[]).map(listOf),
    items: ((items?.results ?? []) as ItemRow[]).map((row) => itemOf(row, byItem.get(row.id) ?? [])),
    purchases: ((purchases?.results ?? []) as PurchaseRow[]).map((row) => purchaseOf(row, viewer, isOwner)),
    canManage: isOwner || viewer?.isAdmin === true,
  }
}

async function count(db: D1Database, sql: string, ...binds: unknown[]): Promise<number> {
  const row = await db.prepare(sql).bind(...binds).first<{ n: number }>()
  return row?.n ?? 0
}

export type Writable = Record<string, string | number | null>

type Table = 'shopping_events' | 'shopping_lists' | 'shopping_items'

export async function updateRow(db: D1Database, table: Table, groupId: string, id: string, sets: Writable): Promise<void> {
  const keys = Object.keys(sets)
  if (keys.length === 0) return
  const assignments = keys.map((key, index) => `${key} = ?${index + 1}`).join(', ')
  const values = keys.map((key) => sets[key] ?? null)
  await db
    .prepare(`UPDATE ${table} SET ${assignments} WHERE id = ?${keys.length + 1} AND group_id = ?${keys.length + 2}`)
    .bind(...values, id, groupId)
    .run()
}

export async function findEvent(db: D1Database, groupId: string, id: string): Promise<ShoppingEvent | null> {
  const row = await db.prepare(`SELECT ${EVENT_COLUMNS} FROM shopping_events WHERE id = ? AND group_id = ? AND deleted_at IS NULL`).bind(id, groupId).first<EventRow>()
  return row ? eventOf(row) : null
}

export async function findList(db: D1Database, groupId: string, id: string): Promise<ShoppingList | null> {
  const row = await db.prepare(`SELECT ${LIST_COLUMNS} FROM shopping_lists WHERE id = ? AND group_id = ? AND deleted_at IS NULL`).bind(id, groupId).first<ListRow>()
  return row ? listOf(row) : null
}

export async function findWritableList(db: D1Database, groupId: string, id: string): Promise<{ list: ShoppingList; readOnly: boolean } | null> {
  const row = await db
    .prepare(`SELECT ${LIST_COLUMNS}, ${LIST_READ_ONLY} AS read_only FROM shopping_lists l WHERE id = ? AND group_id = ? AND deleted_at IS NULL`)
    .bind(id, groupId)
    .first<ListRow & { read_only: number }>()
  return row ? { list: listOf(row), readOnly: row.read_only === 1 } : null
}

export async function findItem(db: D1Database, groupId: string, id: string): Promise<{ item: ShoppingItem; readOnly: boolean } | null> {
  const [found, assignees] = await db.batch([
    db
      .prepare(
        `SELECT i.id, i.list_id, i.name, i.category, i.quantity_milli, i.unit, i.notes, i.optional, i.state, i.sort_order, ${LIST_READ_ONLY} AS read_only
         FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id
         WHERE i.id = ? AND i.group_id = ? AND i.deleted_at IS NULL AND l.deleted_at IS NULL`,
      )
      .bind(id, groupId),
    db.prepare('SELECT member_id FROM shopping_item_assignees WHERE item_id = ? ORDER BY assigned_at, rowid').bind(id),
  ])
  const row = (found?.results as (ItemRow & { read_only: number })[] | undefined)?.[0]
  if (!row) return null
  const memberIds = ((assignees?.results ?? []) as { member_id: string }[]).map((entry) => entry.member_id)
  return { item: itemOf(row, memberIds), readOnly: row.read_only === 1 }
}

const UNBILLED = 'NOT EXISTS (SELECT 1 FROM entries e WHERE e.id = entry_id AND e.deleted_at IS NULL)'

export type Billable = { memberId: string; total: number; purchases: { id: string; total: number }[] }

export async function listBillable(db: D1Database, groupId: string, listId: string): Promise<Billable[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.member_id, p.total_cents FROM shopping_purchases p JOIN shopping_items i ON i.id = p.item_id
       WHERE p.group_id = ? AND i.list_id = ? AND p.deleted_at IS NULL AND i.deleted_at IS NULL AND p.total_cents > 0
         AND NOT EXISTS(SELECT 1 FROM entries e WHERE e.id = p.entry_id AND e.deleted_at IS NULL)
       ORDER BY p.created_at, p.rowid`,
    )
    .bind(groupId, listId)
    .all<{ id: string; member_id: string; total_cents: number }>()
  const byMember = new Map<string, Billable>()
  for (const row of results) {
    const current = byMember.get(row.member_id) ?? { memberId: row.member_id, total: 0, purchases: [] }
    current.total += row.total_cents
    current.purchases.push({ id: row.id, total: row.total_cents })
    byMember.set(row.member_id, current)
  }
  return [...byMember.values()]
}

const STALE_PURCHASES = /malformed JSON/i

export async function billPurchases(db: D1Database, groupId: string, bills: { entry: Entry; billable: Billable }[], userId: string): Promise<boolean> {
  const expected = JSON.stringify(bills.flatMap(({ billable }) => billable.purchases.map((purchase) => ({ ...purchase, memberId: billable.memberId }))))
  const abortWhenStale = db
    .prepare(
      `SELECT CASE WHEN (
         SELECT COUNT(*) FROM json_each(?1) w
         JOIN shopping_purchases p ON p.id = json_extract(w.value, '$.id')
         JOIN shopping_items i ON i.id = p.item_id
         WHERE p.group_id = ?2 AND p.deleted_at IS NULL AND i.deleted_at IS NULL
           AND p.total_cents = json_extract(w.value, '$.total') AND p.member_id = json_extract(w.value, '$.memberId')
           AND ${UNBILLED}
       ) = json_array_length(?1) THEN 1 ELSE json('stale') END AS ok`,
    )
    .bind(expected, groupId)
  const statements = bills.flatMap(({ entry, billable }) => [
    ...entryStatements(db, groupId, entry, userId),
    db
      .prepare('UPDATE shopping_purchases SET entry_id = ?1 WHERE group_id = ?2 AND id IN (SELECT value FROM json_each(?3))')
      .bind(entry.id, groupId, JSON.stringify(billable.purchases.map((purchase) => purchase.id))),
  ])
  try {
    await db.batch([abortWhenStale, ...statements])
    return true
  } catch (error) {
    if (error instanceof Error && STALE_PURCHASES.test(error.message)) return false
    throw error
  }
}

export type PurchaseLookup = { purchase: ShoppingPurchase; billed: boolean; createdByUser: string | null; itemId: string; readOnly: boolean }

export async function findPurchase(db: D1Database, groupId: string, id: string, viewer: Viewer, isOwner: boolean): Promise<PurchaseLookup | null> {
  const row = await db
    .prepare(
      `SELECT p.id, p.item_id, p.member_id, p.quantity_milli, p.total_cents, p.created_by_user, p.created_at, EXISTS(SELECT 1 FROM entries e WHERE e.id = p.entry_id AND e.deleted_at IS NULL) AS billed, ${LIST_READ_ONLY} AS read_only
       FROM shopping_purchases p JOIN shopping_items i ON i.id = p.item_id JOIN shopping_lists l ON l.id = i.list_id
       WHERE p.id = ? AND p.group_id = ? AND p.deleted_at IS NULL AND i.deleted_at IS NULL AND l.deleted_at IS NULL`,
    )
    .bind(id, groupId)
    .first<PurchaseRow & { read_only: number }>()
  if (!row) return null
  return { purchase: purchaseOf(row, viewer, isOwner), billed: row.billed === 1, createdByUser: row.created_by_user, itemId: row.item_id, readOnly: row.read_only === 1 }
}

export type EventValues = { name: string; location: string | null; startDate: string | null; endDate: string | null; budget: number | null }

export async function insertEvent(db: D1Database, groupId: string, id: string, values: EventValues, userId: string, nowIso: string, templateKey: string | null = null): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO shopping_events (id, group_id, name, location, start_date, end_date, budget_cents, template_key, created_by_user, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
       WHERE (SELECT COUNT(*) FROM shopping_events WHERE group_id = ?2 AND deleted_at IS NULL) < ?11`,
    )
    .bind(id, groupId, values.name, values.location, values.startDate, values.endDate, values.budget, templateKey, userId, nowIso, LIMITS.shoppingEventsPerGroup)
    .run()
  return result.meta.changes > 0
}

export type ListValues = { name: string; description: string | null; eventId: string | null; dueDate: string | null }

export async function insertList(db: D1Database, groupId: string, id: string, values: ListValues, userId: string, nowIso: string): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO shopping_lists (id, group_id, event_id, name, description, due_date, created_by_user, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
       WHERE (SELECT COUNT(*) FROM shopping_lists WHERE group_id = ?2 AND deleted_at IS NULL) < ?9`,
    )
    .bind(id, groupId, values.eventId, values.name, values.description, values.dueDate, userId, nowIso, LIMITS.shoppingListsPerGroup)
    .run()
  return result.meta.changes > 0
}

export type ItemValues = {
  name: string
  category: string
  quantity: number | null
  unit: string
  notes: string | null
  optional: boolean
  state: ShoppingItemState
}

export async function insertItem(db: D1Database, groupId: string, listId: string, id: string, values: ItemValues, userId: string, nowIso: string): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO shopping_items (id, list_id, group_id, name, category, quantity_milli, unit, notes, optional, state, sort_order, created_by_user, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM shopping_items WHERE list_id = ?2), ?11, ?12, ?12
       WHERE (SELECT COUNT(*) FROM shopping_items WHERE list_id = ?2 AND deleted_at IS NULL) < ?13`,
    )
    .bind(id, listId, groupId, values.name, values.category, values.quantity, values.unit, values.notes, values.optional ? 1 : 0, values.state, userId, nowIso, LIMITS.shoppingItemsPerList)
    .run()
  return result.meta.changes > 0
}

export async function nextSortOrder(db: D1Database, listId: string): Promise<number> {
  return (await count(db, 'SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM shopping_items WHERE list_id = ?', listId))
}

export async function countListItems(db: D1Database, listId: string): Promise<number> {
  return count(db, 'SELECT COUNT(*) AS n FROM shopping_items WHERE list_id = ? AND deleted_at IS NULL', listId)
}

export async function insertPurchase(
  db: D1Database,
  groupId: string,
  itemId: string,
  id: string,
  values: { memberId: string; quantity: number | null; total: number | null },
  userId: string,
  nowIso: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO shopping_purchases (id, item_id, group_id, member_id, quantity_milli, total_cents, created_by_user, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
       WHERE (SELECT COUNT(*) FROM shopping_purchases WHERE item_id = ?2 AND deleted_at IS NULL) < ?9`,
    )
    .bind(id, itemId, groupId, values.memberId, values.quantity, values.total, userId, nowIso, LIMITS.shoppingPurchasesPerItem)
    .run()
  return result.meta.changes > 0
}

export async function updatePurchase(db: D1Database, groupId: string, id: string, sets: Writable): Promise<boolean> {
  const keys = Object.keys(sets)
  if (keys.length === 0) return true
  const assignments = keys.map((key, index) => `${key} = ?${index + 1}`).join(', ')
  const result = await db
    .prepare(`UPDATE shopping_purchases SET ${assignments} WHERE id = ?${keys.length + 1} AND group_id = ?${keys.length + 2} AND deleted_at IS NULL AND ${UNBILLED}`)
    .bind(...keys.map((key) => sets[key] ?? null), id, groupId)
    .run()
  return result.meta.changes > 0
}

export async function findPurchaseView(db: D1Database, groupId: string, id: string, viewer: Viewer, isOwner: boolean): Promise<ShoppingPurchase | null> {
  return (await findPurchase(db, groupId, id, viewer, isOwner))?.purchase ?? null
}

export async function deletePurchase(db: D1Database, groupId: string, id: string, nowIso: string): Promise<boolean> {
  const result = await db
    .prepare(`UPDATE shopping_purchases SET deleted_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL AND ${UNBILLED}`)
    .bind(nowIso, id, groupId)
    .run()
  return result.meta.changes > 0
}

export async function deleteItem(db: D1Database, groupId: string, id: string, nowIso: string): Promise<void> {
  await db.prepare('UPDATE shopping_items SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 AND group_id = ?3 AND deleted_at IS NULL').bind(nowIso, id, groupId).run()
}

export async function setArchived(db: D1Database, table: 'shopping_events' | 'shopping_lists', groupId: string, id: string, archivedAt: string | null): Promise<void> {
  await db.prepare(`UPDATE ${table} SET archived_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL`).bind(archivedAt, id, groupId).run()
}

export async function unarchiveEvent(db: D1Database, groupId: string, id: string): Promise<'ok' | 'template_in_use'> {
  const row = await db.prepare('SELECT template_key FROM shopping_events WHERE id = ? AND group_id = ? AND deleted_at IS NULL').bind(id, groupId).first<{ template_key: string | null }>()
  if (row?.template_key) {
    const active = await existingTemplateEvent(db, groupId, row.template_key)
    if (active !== null && active !== id) return 'template_in_use'
  }
  await setArchived(db, 'shopping_events', groupId, id, null)
  return 'ok'
}

export async function moveList(db: D1Database, groupId: string, id: string, eventId: string | null): Promise<void> {
  await db.prepare('UPDATE shopping_lists SET event_id = ?, template_key = NULL WHERE id = ? AND group_id = ? AND deleted_at IS NULL').bind(eventId, id, groupId).run()
}

export async function deleteList(db: D1Database, groupId: string, id: string, nowIso: string): Promise<void> {
  await db.prepare('UPDATE shopping_lists SET deleted_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL').bind(nowIso, id, groupId).run()
}

export async function deleteEvent(db: D1Database, groupId: string, id: string, nowIso: string): Promise<void> {
  await db.batch([
    db.prepare('UPDATE shopping_events SET deleted_at = ? WHERE id = ? AND group_id = ? AND deleted_at IS NULL').bind(nowIso, id, groupId),
    db.prepare('UPDATE shopping_lists SET event_id = NULL, template_key = NULL WHERE event_id = ? AND group_id = ?').bind(id, groupId),
  ])
}

export async function restoreEvent(db: D1Database, id: string): Promise<'ok' | 'missing' | 'template_in_use'> {
  try {
    const result = await db.prepare('UPDATE shopping_events SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL').bind(id).run()
    return result.meta.changes > 0 ? 'ok' : 'missing'
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    return 'template_in_use'
  }
}

export async function setAssignee(db: D1Database, itemId: string, memberId: string, nowIso: string): Promise<void> {
  await db.prepare('INSERT OR IGNORE INTO shopping_item_assignees (item_id, member_id, assigned_at) VALUES (?, ?, ?)').bind(itemId, memberId, nowIso).run()
}

export async function clearAssignee(db: D1Database, itemId: string, memberId: string): Promise<void> {
  await db.prepare('DELETE FROM shopping_item_assignees WHERE item_id = ? AND member_id = ?').bind(itemId, memberId).run()
}

export async function duplicateList(
  db: D1Database,
  groupId: string,
  sourceId: string,
  newId: string,
  name: string,
  userId: string,
  nowIso: string,
): Promise<boolean> {
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO shopping_lists (id, group_id, event_id, name, description, due_date, created_by_user, created_at)
         SELECT ?1, group_id, (SELECT v.id FROM shopping_events v WHERE v.id = event_id AND v.archived_at IS NULL AND v.deleted_at IS NULL), ?2, description, due_date, ?3, ?4 FROM shopping_lists
         WHERE id = ?5 AND group_id = ?6 AND deleted_at IS NULL
           AND (SELECT COUNT(*) FROM shopping_lists WHERE group_id = ?6 AND deleted_at IS NULL) < ?7`,
      )
      .bind(newId, name, userId, nowIso, sourceId, groupId, LIMITS.shoppingListsPerGroup),
    db
      .prepare(
        `INSERT INTO shopping_items (id, list_id, group_id, name, category, quantity_milli, unit, notes, optional, state, sort_order, created_by_user, created_at, updated_at)
         SELECT lower(hex(randomblob(16))), ?1, group_id, name, category, quantity_milli, unit, notes, optional, 'active', sort_order, ?2, ?3, ?3
         FROM shopping_items WHERE list_id = ?4 AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM shopping_lists WHERE id = ?1)`,
      )
      .bind(newId, userId, nowIso, sourceId),
  ])
  return (results[0]?.meta.changes ?? 0) > 0
}

export type TemplateOutcome = { eventId: string; created: boolean } | 'too_many_events' | 'too_many_lists'

async function existingTemplateEvent(db: D1Database, groupId: string, key: string): Promise<string | null> {
  const row = await db.prepare('SELECT id FROM shopping_events WHERE group_id = ? AND template_key = ? AND deleted_at IS NULL AND archived_at IS NULL').bind(groupId, key).first<{ id: string }>()
  return row?.id ?? null
}

export async function applyTemplate(db: D1Database, groupId: string, template: ShoppingTemplate, userId: string, nowIso: string): Promise<TemplateOutcome> {
  const existing = await existingTemplateEvent(db, groupId, template.key)
  if (existing) return { eventId: existing, created: false }
  if ((await count(db, 'SELECT COUNT(*) AS n FROM shopping_events WHERE group_id = ? AND deleted_at IS NULL', groupId)) >= LIMITS.shoppingEventsPerGroup) return 'too_many_events'
  const lists = await count(db, 'SELECT COUNT(*) AS n FROM shopping_lists WHERE group_id = ? AND deleted_at IS NULL', groupId)
  if (lists + template.lists.length > LIMITS.shoppingListsPerGroup) return 'too_many_lists'

  const eventId = crypto.randomUUID()
  const statements = [
    db
      .prepare(
        `INSERT INTO shopping_events (id, group_id, name, start_date, end_date, template_key, created_by_user, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(eventId, groupId, template.event.name, template.event.startDate, template.event.endDate, template.key, userId, nowIso),
  ]
  for (const list of template.lists) {
    const listId = crypto.randomUUID()
    const payload = JSON.stringify(list.items.map((entry) => ({ name: entry.name, category: entry.category, quantity: entry.quantity, unit: entry.unit, notes: entry.notes ?? null })))
    statements.push(
      db
        .prepare(
          `INSERT INTO shopping_lists (id, group_id, event_id, name, due_date, template_key, created_by_user, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(listId, groupId, eventId, list.name, list.dueDate, `${template.key}:${list.key}`, userId, nowIso),
      db
        .prepare(
          `INSERT INTO shopping_items (id, list_id, group_id, name, category, quantity_milli, unit, notes, optional, state, sort_order, created_by_user, created_at, updated_at)
           SELECT lower(hex(randomblob(16))), ?2, ?3, json_extract(value, '$.name'), json_extract(value, '$.category'), json_extract(value, '$.quantity'),
                  json_extract(value, '$.unit'), json_extract(value, '$.notes'), 0, 'active', CAST(key AS INTEGER) + 1, ?4, ?5, ?5
           FROM json_each(?1)`,
        )
        .bind(payload, listId, groupId, userId, nowIso),
    )
  }
  try {
    await db.batch(statements)
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const winner = await existingTemplateEvent(db, groupId, template.key)
    if (winner) return { eventId: winner, created: false }
    throw error
  }
  return { eventId, created: true }
}
