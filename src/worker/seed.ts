import type { D1Database } from '@cloudflare/workers-types'
import type { EntryInput } from '../shared/contract'
import { namedTransfers } from '../shared/scenarios'
import type { Scenario } from '../shared/scenarios'
import { buildEntry, normalizeInput } from './entries'
import { countEntries, countMembers, insertEntry, insertMember, setPriorityReceiver } from './db'
import { buildState } from './state'

export const SEED_SUFFIX = ' (teste)'

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(',')
}

export async function clearSeed(db: D1Database, groupId: string): Promise<{ members: number; entries: number }> {
  const { results: memberRows } = await db
    .prepare('SELECT id FROM members WHERE group_id = ? AND name LIKE ?')
    .bind(groupId, `%${SEED_SUFFIX}`)
    .all<{ id: string }>()
  const memberIds = memberRows.map((row) => row.id)
  if (memberIds.length === 0) return { members: 0, entries: 0 }

  const marks = placeholders(memberIds.length)
  const { results: entryRows } = await db
    .prepare(
      `SELECT id FROM entries WHERE paid_by IN (${marks}) OR from_id IN (${marks}) OR to_id IN (${marks})
       OR id IN (SELECT entry_id FROM entry_shares WHERE member_id IN (${marks}))`,
    )
    .bind(...memberIds, ...memberIds, ...memberIds, ...memberIds)
    .all<{ id: string }>()
  const entryIds = entryRows.map((row) => row.id)

  const statements = []
  if (entryIds.length > 0) {
    const entryMarks = placeholders(entryIds.length)
    statements.push(
      db.prepare(`DELETE FROM entry_item_shares WHERE item_id IN (SELECT id FROM entry_items WHERE entry_id IN (${entryMarks}))`).bind(...entryIds),
      db.prepare(`DELETE FROM entry_items WHERE entry_id IN (${entryMarks})`).bind(...entryIds),
      db.prepare(`DELETE FROM entry_receipts WHERE entry_id IN (${entryMarks})`).bind(...entryIds),
      db.prepare(`DELETE FROM entry_shares WHERE entry_id IN (${entryMarks})`).bind(...entryIds),
      db.prepare(`DELETE FROM entries WHERE id IN (${entryMarks})`).bind(...entryIds),
    )
  }
  statements.push(
    db.prepare(`DELETE FROM shopping_purchases WHERE member_id IN (${marks})`).bind(...memberIds),
    db.prepare(`DELETE FROM shopping_item_assignees WHERE member_id IN (${marks})`).bind(...memberIds),
  )
  statements.push(db.prepare(`DELETE FROM members WHERE id IN (${marks})`).bind(...memberIds))
  await db.batch(statements)
  return { members: memberIds.length, entries: entryIds.length }
}

export async function clearAll(db: D1Database, groupId: string): Promise<{ members: number; entries: number }> {
  const [members, entries] = await Promise.all([countMembers(db, groupId), countEntries(db, groupId)])
  const scoped = '(SELECT id FROM entries WHERE group_id = ?)'
  await db.batch([
    db.prepare('DELETE FROM shopping_purchases WHERE group_id = ?').bind(groupId),
    db.prepare('DELETE FROM shopping_item_assignees WHERE item_id IN (SELECT id FROM shopping_items WHERE group_id = ?)').bind(groupId),
    db.prepare('DELETE FROM shopping_items WHERE group_id = ?').bind(groupId),
    db.prepare('DELETE FROM shopping_lists WHERE group_id = ?').bind(groupId),
    db.prepare('DELETE FROM shopping_events WHERE group_id = ?').bind(groupId),
    db.prepare(`DELETE FROM entry_item_shares WHERE item_id IN (SELECT id FROM entry_items WHERE entry_id IN ${scoped})`).bind(groupId),
    db.prepare(`DELETE FROM entry_items WHERE entry_id IN ${scoped}`).bind(groupId),
    db.prepare(`DELETE FROM entry_receipts WHERE entry_id IN ${scoped}`).bind(groupId),
    db.prepare(`DELETE FROM entry_shares WHERE entry_id IN ${scoped}`).bind(groupId),
    db.prepare('DELETE FROM entries WHERE group_id = ?').bind(groupId),
    db.prepare('DELETE FROM members WHERE group_id = ?').bind(groupId),
  ])
  return { members, entries }
}

export async function seedScenario(db: D1Database, groupId: string, groupName: string, scenario: Scenario) {
  await clearSeed(db, groupId)
  const now = new Date().toISOString()
  const ids = new Map(scenario.members.map((name) => [name, crypto.randomUUID()]))
  const idOf = (name: string): string => ids.get(name)!

  for (const name of scenario.members) await insertMember(db, groupId, { id: idOf(name), name: `${name}${SEED_SUFFIX}` }, now)
  for (const [debtor, receiver] of Object.entries(scenario.priorities)) await setPriorityReceiver(db, groupId, idOf(debtor), idOf(receiver))

  const inputs: EntryInput[] = [
    ...scenario.expenses.map(
      (expense): EntryInput => ({
        kind: 'expense',
        description: `${expense.description}${SEED_SUFFIX}`,
        amount: Object.values(expense.shares).reduce((sum, amount) => sum + amount, 0),
        paidBy: idOf(expense.paidBy),
        date: now.slice(0, 10),
        split: { mode: 'exact', shares: Object.entries(expense.shares).map(([name, amount]) => ({ memberId: idOf(name), amount })) },
      }),
    ),
    ...(scenario.payments ?? []).map(
      (payment): EntryInput => ({ kind: 'payment', amount: payment.amount, from: idOf(payment.from), to: idOf(payment.to), date: now.slice(0, 10) }),
    ),
  ]
  for (const input of inputs) await insertEntry(db, groupId, buildEntry(normalizeInput(input), crypto.randomUUID(), now, now))

  const state = await buildState(db, groupName, undefined, groupId)
  const nameOf = (id: string): string => (state.members.find((member) => member.id === id)?.name ?? id).replace(SEED_SUFFIX, '')
  const actual = namedTransfers(state.settlements, nameOf)
  const key = (transfer: { from: string; to: string; amount: number }): string => `${transfer.from}>${transfer.to}:${transfer.amount}`
  const ok = actual.length === scenario.expected.length && actual.every((transfer, index) => key(transfer) === key(scenario.expected[index]!))
  return {
    scenario: { id: scenario.id, title: scenario.title, note: scenario.note },
    expected: scenario.expected,
    actual,
    ok,
    otherData: state.members.some((member) => !member.name.endsWith(SEED_SUFFIX)),
  }
}
