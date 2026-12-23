import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ShoppingEvent, ShoppingItem, ShoppingList, ShoppingPurchase, ShoppingState } from '../../src/shared/contract'
import { itemStatus } from '../../src/shared/shopping'
import { SHOPPING_TEMPLATES } from '../../src/shared/shoppingTemplates'
import { buildEntry } from '../../src/worker/entries'
import { billPurchases, deletePurchase, listBillable, updatePurchase } from '../../src/worker/shopping'
import { addGroup, api, memberFor, post, resetDb } from './helpers'

beforeEach(resetDb)

const TEMPLATE = SHOPPING_TEMPLATES[0]?.key ?? ''

function patch(path: string, body: unknown, cookie?: string | null): Promise<Response> {
  return api(path, { method: 'PATCH', body: JSON.stringify(body) }, cookie)
}

function put(path: string, cookie?: string | null): Promise<Response> {
  return api(path, { method: 'PUT' }, cookie)
}

function del(path: string, cookie?: string | null): Promise<Response> {
  return api(path, { method: 'DELETE' }, cookie)
}

async function state(cookie?: string | null): Promise<ShoppingState> {
  return (await (await api('/shopping', {}, cookie)).json()) as ShoppingState
}

async function statusOf(itemId: string): Promise<string> {
  const data = await state()
  const item = data.items.find((entry) => entry.id === itemId)
  if (!item) throw new Error('item missing')
  return itemStatus(item, data.purchases.filter((purchase) => purchase.itemId === itemId))
}

async function setup() {
  const ana = await memberFor('ana@example.com', 'Ana')
  const bia = await memberFor('bia@example.com', 'Bia')
  const owner = await memberFor('dono@example.com', 'Dono', 'g1', 'owner')
  return { ana, bia, owner }
}

async function newList(cookie: string, body: Record<string, unknown> = {}): Promise<ShoppingList> {
  const res = await post('/shopping/lists', { name: 'Mercado', ...body }, cookie)
  expect(res.status).toBe(201)
  return (await res.json()) as ShoppingList
}

const itemBody = (over: Record<string, unknown> = {}) => ({ name: 'Arroz', category: 'mercearia', quantity: 2000, unit: 'kg', ...over })

async function newItem(cookie: string, listId: string, over: Record<string, unknown> = {}): Promise<ShoppingItem> {
  const res = await post(`/shopping/lists/${listId}/items`, itemBody(over), cookie)
  expect(res.status).toBe(201)
  return (await res.json()) as ShoppingItem
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code
}

describe('shopping access', () => {
  it('requires a session, membership and an open group', async () => {
    const { ana } = await setup()
    expect((await api('/shopping', {}, null)).status).toBe(401)
    const outsider = await memberFor('fora@example.com', 'Fora', 'other')
    await addGroup('other')
    expect((await api('/shopping', {}, outsider.cookie)).status).toBe(404)
    expect((await api('/shopping', {}, ana.cookie)).status).toBe(200)
    await env.DB.prepare("UPDATE groups SET archived_at = ? WHERE id = 'g1'").bind(new Date().toISOString()).run()
    const res = await post('/shopping/lists', { name: 'X' }, ana.cookie)
    expect(res.status).toBe(409)
    expect(await errorCode(res)).toBe('group_archived')
    expect((await api('/shopping', {}, ana.cookie)).status).toBe(200)
  })
})

describe('events and lists', () => {
  it('creates, edits, archives and deletes an event', async () => {
    const { ana, owner } = await setup()
    const created = await post('/shopping/events', { name: 'Viagem', location: ' Praia ', startDate: '2026-12-30', endDate: '2027-01-02', budget: 50000 }, ana.cookie)
    expect(created.status).toBe(201)
    const event = (await created.json()) as ShoppingEvent
    expect(event).toMatchObject({ name: 'Viagem', location: 'Praia', budget: 50000, archived: false })

    expect((await post('/shopping/events', { name: 'Ruim', startDate: '2026-12-30', endDate: '2026-12-01' }, ana.cookie)).status).toBe(422)
    expect((await patch(`/shopping/events/${event.id}`, { endDate: '2026-12-01' }, ana.cookie)).status).toBe(422)
    const edited = await patch(`/shopping/events/${event.id}`, { name: 'Viagem 2', location: null, budget: null }, ana.cookie)
    const editedEvent = (await edited.json()) as ShoppingEvent
    expect(editedEvent.name).toBe('Viagem 2')
    expect(editedEvent.budget).toBeUndefined()

    const list = await newList(ana.cookie, { eventId: event.id })
    expect(list.eventId).toBe(event.id)

    expect((await post(`/shopping/events/${event.id}/archive`, {}, ana.cookie)).status).toBe(403)
    expect((await post(`/shopping/events/${event.id}/archive`, {}, owner.cookie)).status).toBe(204)
    expect((await patch(`/shopping/events/${event.id}`, { name: 'Z' }, ana.cookie)).status).toBe(409)
    expect((await state()).events[0]?.archived).toBe(true)
    expect((await post(`/shopping/events/${event.id}/unarchive`, {}, owner.cookie)).status).toBe(204)
    expect((await state()).events[0]?.archived).toBe(false)

    expect((await del(`/shopping/events/${event.id}`, ana.cookie)).status).toBe(403)
    expect((await del(`/shopping/events/${event.id}`, owner.cookie)).status).toBe(204)
    const after = await state()
    expect(after.events).toHaveLength(0)
    expect(after.lists[0]?.eventId).toBeNull()
    expect((await del(`/shopping/events/${event.id}`, owner.cookie)).status).toBe(404)
  })

  it('links a list only to an event of the same group', async () => {
    const { ana } = await setup()
    await addGroup('other')
    const foreign = crypto.randomUUID()
    await env.DB.prepare("INSERT INTO shopping_events (id, group_id, name, created_at) VALUES (?, 'other', 'X', ?)").bind(foreign, new Date().toISOString()).run()
    expect((await post('/shopping/lists', { name: 'L', eventId: foreign }, ana.cookie)).status).toBe(422)
    const list = await newList(ana.cookie)
    expect((await patch(`/shopping/lists/${list.id}`, { eventId: foreign }, ana.cookie)).status).toBe(422)
    const event = (await (await post('/shopping/events', { name: 'E' }, ana.cookie)).json()) as ShoppingEvent
    const linked = await patch(`/shopping/lists/${list.id}`, { eventId: event.id, name: 'Nova', description: ' texto ', dueDate: '2026-12-31' }, ana.cookie)
    expect(await linked.json()).toMatchObject({ eventId: event.id, name: 'Nova', description: 'texto', dueDate: '2026-12-31' })
    expect((await patch('/shopping/lists/nope', { name: 'x' }, ana.cookie)).status).toBe(404)
  })

  it('archives, unarchives and deletes lists with permissions', async () => {
    const { ana, owner } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    expect((await post(`/shopping/lists/${list.id}/archive`, {}, ana.cookie)).status).toBe(403)
    expect((await post(`/shopping/lists/${list.id}/archive`, {}, owner.cookie)).status).toBe(204)
    expect((await patch(`/shopping/lists/${list.id}`, { name: 'Z' }, ana.cookie)).status).toBe(409)
    expect((await post(`/shopping/lists/${list.id}/items`, itemBody(), ana.cookie)).status).toBe(409)
    expect((await patch(`/shopping/items/${item.id}`, { name: 'Z' }, ana.cookie)).status).toBe(409)
    expect((await del(`/shopping/items/${item.id}`, ana.cookie)).status).toBe(409)
    expect((await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100 }, ana.cookie)).status).toBe(409)
    expect((await put(`/shopping/items/${item.id}/assignees/me`, ana.cookie)).status).toBe(409)
    expect((await post(`/shopping/lists/${list.id}/unarchive`, {}, owner.cookie)).status).toBe(204)
    expect((await del(`/shopping/lists/${list.id}`, ana.cookie)).status).toBe(403)
    expect((await del(`/shopping/lists/${list.id}`, owner.cookie)).status).toBe(204)
    const after = await state()
    expect(after.lists).toHaveLength(0)
    expect(after.items).toHaveLength(0)
    expect((await del(`/shopping/lists/${list.id}`, owner.cookie)).status).toBe(404)
    expect((await post('/shopping/lists/nope/archive', {}, owner.cookie)).status).toBe(404)
    expect((await post('/shopping/lists/nope/unarchive', {}, owner.cookie)).status).toBe(404)
    expect((await post('/shopping/events/nope/archive', {}, owner.cookie)).status).toBe(404)
    expect((await post('/shopping/events/nope/unarchive', {}, owner.cookie)).status).toBe(404)
  })

  it('duplicates a list without purchases or assignees', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie, { name: 'Lista original' })
    const item = await newItem(ana.cookie, list.id, { notes: 'marca X' })
    await put(`/shopping/items/${item.id}/assignees/me`, ana.cookie)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 2000, total: 1000 }, ana.cookie)

    const copy = await post(`/shopping/lists/${list.id}/duplicate`, {}, ana.cookie)
    expect(copy.status).toBe(201)
    const created = (await copy.json()) as ShoppingList
    expect(created.name).toBe('Lista original (cópia)')
    const after = await state()
    const copied = after.items.filter((entry) => entry.listId === created.id)
    expect(copied).toHaveLength(1)
    expect(copied[0]).toMatchObject({ name: 'Arroz', notes: 'marca X', state: 'active', assigneeIds: [] })
    expect(after.purchases.filter((purchase) => purchase.itemId === copied[0]?.id)).toHaveLength(0)

    const named = await post(`/shopping/lists/${list.id}/duplicate`, { name: 'Outra' }, ana.cookie)
    expect(((await named.json()) as ShoppingList).name).toBe('Outra')
    const long = await newList(ana.cookie, { name: 'a'.repeat(40) })
    const truncated = (await (await post(`/shopping/lists/${long.id}/duplicate`, {}, ana.cookie)).json()) as ShoppingList
    expect(truncated.name.length).toBeLessThanOrEqual(40)
    expect((await post('/shopping/lists/nope/duplicate', {}, ana.cookie)).status).toBe(404)
  })
})

describe('items', () => {
  it('creates, edits, moves and deletes items', async () => {
    const { ana } = await setup()
    const a = await newList(ana.cookie, { name: 'A' })
    const b = await newList(ana.cookie, { name: 'B' })
    const item = await newItem(ana.cookie, a.id, { quantity: 1500, unit: 'l', notes: '  gelada ', optional: true })
    expect(item).toMatchObject({ quantity: 1500, unit: 'l', notes: 'gelada', optional: true, state: 'active' })
    const undefinedQuantity = await newItem(ana.cookie, a.id, { name: 'Sal', quantity: null })
    expect(undefinedQuantity.quantity).toBeNull()
    expect(undefinedQuantity.sortOrder).toBeGreaterThan(item.sortOrder)

    const edited = await patch(`/shopping/items/${item.id}`, { name: 'Leite', state: 'already_have', quantity: null, notes: '', optional: false }, ana.cookie)
    expect(await edited.json()).toMatchObject({ name: 'Leite', state: 'already_have', quantity: null, optional: false })
    const moved = await patch(`/shopping/items/${item.id}`, { listId: b.id }, ana.cookie)
    expect(((await moved.json()) as ShoppingItem).listId).toBe(b.id)
    expect((await patch(`/shopping/items/${item.id}`, { listId: 'nope' }, ana.cookie)).status).toBe(404)
    expect((await patch('/shopping/items/nope', { name: 'x' }, ana.cookie)).status).toBe(404)

    expect((await post(`/shopping/lists/${a.id}/items`, itemBody({ name: ' ' }), ana.cookie)).status).toBe(422)
    expect((await post(`/shopping/lists/${a.id}/items`, itemBody({ category: 'x' }), ana.cookie)).status).toBe(400)
    expect((await post('/shopping/lists/nope/items', itemBody(), ana.cookie)).status).toBe(404)

    expect((await del(`/shopping/items/${item.id}`, ana.cookie)).status).toBe(204)
    expect((await state()).items.map((entry) => entry.id)).not.toContain(item.id)
    expect((await del(`/shopping/items/${item.id}`, ana.cookie)).status).toBe(404)
  })

  it('refuses to move into an archived list', async () => {
    const { ana, owner } = await setup()
    const a = await newList(ana.cookie)
    const b = await newList(ana.cookie)
    const item = await newItem(ana.cookie, a.id)
    await post(`/shopping/lists/${b.id}/archive`, {}, owner.cookie)
    expect((await patch(`/shopping/items/${item.id}`, { listId: b.id }, ana.cookie)).status).toBe(409)
  })

  it('assigns and releases the viewer', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    expect((await put(`/shopping/items/${item.id}/assignees/me`, ana.cookie)).status).toBe(204)
    expect((await put(`/shopping/items/${item.id}/assignees/me`, ana.cookie)).status).toBe(204)
    expect((await put(`/shopping/items/${item.id}/assignees/me`, bia.cookie)).status).toBe(204)
    expect((await state()).items[0]?.assigneeIds.sort()).toEqual([ana.id, bia.id].sort())
    expect((await del(`/shopping/items/${item.id}/assignees/me`, ana.cookie)).status).toBe(204)
    expect((await state()).items[0]?.assigneeIds).toEqual([bia.id])
    expect((await put('/shopping/items/nope/assignees/me', ana.cookie)).status).toBe(404)
    expect((await del('/shopping/items/nope/assignees/me', ana.cookie)).status).toBe(404)
    expect((await put(`/shopping/items/${item.id}/assignees/me`)).status).toBe(403)
    expect((await del(`/shopping/items/${item.id}/assignees/me`)).status).toBe(403)
  })

  it('enforces limits', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    const now = new Date().toISOString()
    const rows = Array.from({ length: 300 }, (_, index) =>
      env.DB.prepare("INSERT INTO shopping_items (id, list_id, group_id, name, category, unit, sort_order, created_at, updated_at) VALUES (?, ?, 'g1', 'x', 'outros', 'un', ?, ?, ?)").bind(
        crypto.randomUUID(),
        list.id,
        index,
        now,
        now,
      ),
    )
    await env.DB.batch(rows)
    const over = await post(`/shopping/lists/${list.id}/items`, itemBody(), ana.cookie)
    expect(over.status).toBe(422)
    expect(await errorCode(over)).toBe('too_many_items')
    const other = await newList(ana.cookie)
    const single = await newItem(ana.cookie, other.id)
    expect((await patch(`/shopping/items/${single.id}`, { listId: list.id }, ana.cookie)).status).toBe(422)

    await env.DB.batch(
      Array.from({ length: 29 }, () => env.DB.prepare("INSERT INTO shopping_events (id, group_id, name, created_at) VALUES (?, 'g1', 'e', ?)").bind(crypto.randomUUID(), now)),
    )
    expect((await post('/shopping/events', { name: 'e' }, ana.cookie)).status).toBe(201)
    expect((await post('/shopping/events', { name: 'e' }, ana.cookie)).status).toBe(422)

    await env.DB.batch(
      Array.from({ length: 57 }, () => env.DB.prepare("INSERT INTO shopping_lists (id, group_id, name, created_at) VALUES (?, 'g1', 'l', ?)").bind(crypto.randomUUID(), now)),
    )
    expect((await post('/shopping/lists', { name: 'l' }, ana.cookie)).status).toBe(201)
    expect((await post('/shopping/lists', { name: 'l' }, ana.cookie)).status).toBe(422)
    expect((await post(`/shopping/lists/${other.id}/duplicate`, {}, ana.cookie)).status).toBe(422)
  })
})

describe('purchases', () => {
  it('records full, partial and priceless purchases', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id, { quantity: 3000 })

    const first = await post(`/shopping/items/${item.id}/purchases`, { quantity: 1500, total: 1250 }, ana.cookie)
    expect(first.status).toBe(201)
    const purchase = (await first.json()) as ShoppingPurchase
    expect(purchase).toMatchObject({ itemId: item.id, memberId: ana.id, quantity: 1500, total: 1250, canEdit: true })
    expect(await statusOf(item.id)).toBe('partial')

    const second = await post(`/shopping/items/${item.id}/purchases`, { quantity: 1500, total: null }, bia.cookie)
    expect(second.status).toBe(201)
    expect(await second.json()).toMatchObject({ memberId: bia.id, total: null })
    expect(await statusOf(item.id)).toBe('purchased')

    const blank = await newItem(ana.cookie, list.id, { name: 'Sal', quantity: null })
    expect((await post(`/shopping/items/${blank.id}/purchases`, { quantity: null, total: null }, ana.cookie)).status).toBe(201)
    expect(await statusOf(blank.id)).toBe('purchased')

    const decimal = await newItem(ana.cookie, list.id, { name: 'Queijo', quantity: 500, unit: 'kg' })
    await post(`/shopping/items/${decimal.id}/purchases`, { quantity: 500, total: 3000 }, ana.cookie)
    expect(await statusOf(decimal.id)).toBe('purchased')
  })

  it('buys on behalf of another member and validates the member', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    const proxy = await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100, memberId: bia.id }, ana.cookie)
    expect(await proxy.json()).toMatchObject({ memberId: bia.id, canEdit: true })
    const unknown = await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100, memberId: 'nope' }, ana.cookie)
    expect(unknown.status).toBe(400)
    expect(await errorCode(unknown)).toBe('unknown_member')
    const noMember = await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100 })
    expect(noMember.status).toBe(400)
    expect(await errorCode(noMember)).toBe('member_required')
    expect((await post('/shopping/items/nope/purchases', { quantity: 1, total: 1 }, ana.cookie)).status).toBe(404)
  })

  it('answers a new purchase exactly as the state shows it', async () => {
    const { ana, bia, owner } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    for (const cookie of [ana.cookie, owner.cookie]) {
      const created = (await (await post(`/shopping/items/${item.id}/purchases`, { quantity: 500, total: null, memberId: bia.id }, cookie)).json()) as ShoppingPurchase
      expect((await state(cookie)).purchases.find((entry) => entry.id === created.id)).toEqual(created)
    }
  })

  it('refuses purchases on items already owned or cancelled', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    for (const state of ['already_have', 'cancelled']) {
      const item = await newItem(ana.cookie, list.id, { state })
      const res = await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100 }, ana.cookie)
      expect(res.status).toBe(409)
      expect(await errorCode(res)).toBe('item_not_active')
    }
  })

  it('edits and undoes purchases only for the creator, owner or admin', async () => {
    const { ana, bia, owner } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    const created = (await (await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 500 }, ana.cookie)).json()) as ShoppingPurchase

    const seen = (await state(bia.cookie)).purchases.find((entry) => entry.id === created.id)
    expect(seen?.canEdit).toBe(false)
    expect((await patch(`/shopping/purchases/${created.id}`, { total: 1 }, bia.cookie)).status).toBe(403)
    expect((await del(`/shopping/purchases/${created.id}`, bia.cookie)).status).toBe(403)

    const edited = await patch(`/shopping/purchases/${created.id}`, { total: 900, quantity: 2000, memberId: bia.id }, ana.cookie)
    expect(await edited.json()).toMatchObject({ total: 900, quantity: 2000, memberId: bia.id })
    expect((await patch(`/shopping/purchases/${created.id}`, { total: 800 }, owner.cookie)).status).toBe(200)
    expect((await patch(`/shopping/purchases/${created.id}`, { total: 700 })).status).toBe(200)
    expect((await patch(`/shopping/purchases/${created.id}`, { memberId: 'nope' }, ana.cookie)).status).toBe(400)
    expect((await patch('/shopping/purchases/nope', { total: 1 }, ana.cookie)).status).toBe(404)

    expect((await del(`/shopping/purchases/${created.id}`, ana.cookie)).status).toBe(204)
    expect((await state()).purchases).toHaveLength(0)
    expect(await statusOf(item.id)).toBe('pending')
    expect((await del(`/shopping/purchases/${created.id}`, ana.cookie)).status).toBe(404)
  })

  it('limits purchases per item', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id, { quantity: null })
    const now = new Date().toISOString()
    await env.DB.batch(
      Array.from({ length: 50 }, () =>
        env.DB.prepare("INSERT INTO shopping_purchases (id, item_id, group_id, member_id, created_at) VALUES (?, ?, 'g1', ?, ?)").bind(crypto.randomUUID(), item.id, ana.id, now),
      ),
    )
    const res = await post(`/shopping/items/${item.id}/purchases`, { quantity: null, total: null }, ana.cookie)
    expect(res.status).toBe(422)
    expect(await errorCode(res)).toBe('too_many_purchases')
  })
})

describe('templates', () => {
  it('creates the template once and is idempotent', async () => {
    const { ana } = await setup()
    const first = await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie)
    expect(first.status).toBe(201)
    const { eventId } = (await first.json()) as { eventId: string }
    const second = await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie)
    expect(second.status).toBe(200)
    expect(((await second.json()) as { eventId: string }).eventId).toBe(eventId)

    const data = await state()
    expect(data.events).toHaveLength(1)
    expect(data.lists).toHaveLength(2)
    expect(data.items).toHaveLength(81)
    expect(new Set(data.items.map((entry) => entry.name)).size).toBe(70)
    expect(data.lists.every((entry) => entry.eventId === eventId)).toBe(true)
    expect(data.items.every((entry) => entry.state === 'active')).toBe(true)
  })

  it('answers 404 for unknown keys and allows recreating after delete', async () => {
    const { ana, owner } = await setup()
    expect((await post('/shopping/templates/nope', {}, ana.cookie)).status).toBe(404)
    const { eventId } = (await (await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie)).json()) as { eventId: string }
    await del(`/shopping/events/${eventId}`, owner.cookie)
    const again = await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie)
    expect(again.status).toBe(201)
  })

  it('allows a new template event once the previous one is archived', async () => {
    const { ana, owner } = await setup()
    const first = (await (await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie)).json()) as { eventId: string }
    expect((await post(`/shopping/events/${first.eventId}/archive`, {}, owner.cookie)).status).toBe(204)
    const second = await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie)
    expect(second.status).toBe(201)
    const created = (await second.json()) as { eventId: string }
    expect(created.eventId).not.toBe(first.eventId)
    expect((await state()).events).toHaveLength(2)
    expect(await errorCode(await post(`/shopping/events/${first.eventId}/unarchive`, {}, owner.cookie))).toBe('template_in_use')
    expect((await post(`/shopping/events/${created.eventId}/archive`, {}, owner.cookie)).status).toBe(204)
    expect((await post(`/shopping/events/${first.eventId}/unarchive`, {}, owner.cookie)).status).toBe(204)
  })

  it('respects event and list limits', async () => {
    const { ana } = await setup()
    const now = new Date().toISOString()
    await env.DB.batch(
      Array.from({ length: 30 }, () => env.DB.prepare("INSERT INTO shopping_events (id, group_id, name, created_at) VALUES (?, 'g1', 'e', ?)").bind(crypto.randomUUID(), now)),
    )
    expect(await errorCode(await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie))).toBe('too_many_events')
    await env.DB.prepare("DELETE FROM shopping_events WHERE group_id = 'g1'").run()
    await env.DB.batch(
      Array.from({ length: 59 }, () => env.DB.prepare("INSERT INTO shopping_lists (id, group_id, name, created_at) VALUES (?, 'g1', 'l', ?)").bind(crypto.randomUUID(), now)),
    )
    expect(await errorCode(await post(`/shopping/templates/${TEMPLATE}`, {}, ana.cookie))).toBe('too_many_lists')
  })
})

describe('shopping and members, accounts and export', () => {
  it('refuses to remove a member with purchases and clears assignees otherwise', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    await put(`/shopping/items/${item.id}/assignees/me`, bia.cookie)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100 }, ana.cookie)

    expect((await api(`/members/${ana.id}`, { method: 'DELETE' })).status).toBeGreaterThanOrEqual(400)
    expect((await state()).purchases).toHaveLength(1)

    expect((await api(`/members/${bia.id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await state()).items[0]?.assigneeIds).toEqual([])
  })

  it('keeps shopping rows when an account is deleted', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 100 }, ana.cookie)
    const res = await api('/me', { method: 'DELETE' }, ana.cookie)
    expect([200, 204]).toContain(res.status)
    const row = await env.DB.prepare('SELECT created_by_user FROM shopping_lists WHERE id = ?').bind(list.id).first<{ created_by_user: string | null }>()
    expect(row?.created_by_user).toBeNull()
  })

  it('includes shopping in the group and admin exports', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    await newItem(ana.cookie, list.id)
    const exported = (await (await api('/export')).json()) as { shopping: ShoppingState }
    expect(exported.shopping.lists).toHaveLength(1)
    expect(exported.shopping.items).toHaveLength(1)
    expect(exported.shopping.lists[0]?.id).toBe(list.id)

    const adminExport = await api('/admin/export', { headers: { 'X-Admin-Key': (env as unknown as { ADMIN_KEY: string }).ADMIN_KEY } })
    expect(adminExport.status).toBe(200)
    const body = (await adminExport.json()) as { groups: { shopping: ShoppingState }[] }
    expect(body.groups.some((group) => group.shopping.lists.length === 1)).toBe(true)
  })
})

describe('billing a list into expenses', () => {
  async function entriesOf(cookie: string) {
    const body = (await (await api('/state', {}, cookie)).json()) as { entries: { kind: string; description: string; amount: number; paidBy: string; shares: { memberId: string }[] }[] }
    return body.entries
  }

  it('creates one expense per payer, marks purchases as billed and is idempotent', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie, { name: 'Mercado' })
    const rice = await newItem(ana.cookie, list.id)
    const salt = await newItem(ana.cookie, list.id, { name: 'Sal' })
    await post(`/shopping/items/${rice.id}/purchases`, { quantity: 2000, total: 1000 }, ana.cookie)
    await post(`/shopping/items/${rice.id}/purchases`, { quantity: null, total: 500 }, ana.cookie)
    await post(`/shopping/items/${salt.id}/purchases`, { quantity: 1000, total: 700 }, bia.cookie)
    await post(`/shopping/items/${salt.id}/purchases`, { quantity: 1000, total: null }, bia.cookie)

    const res = await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id, bia.id], date: '2026-12-31' }, ana.cookie)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ entries: 2, amount: 2200 })

    const entries = await entriesOf(ana.cookie)
    expect(entries).toHaveLength(2)
    expect(entries.find((entry) => entry.paidBy === ana.id)).toMatchObject({ amount: 1500, description: 'Compras: Mercado' })
    expect(entries.find((entry) => entry.paidBy === bia.id)?.shares).toHaveLength(2)

    const data = await state(ana.cookie)
    expect(data.purchases.filter((purchase) => purchase.billed)).toHaveLength(3)

    const again = await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)
    expect(again.status).toBe(409)
    expect(await errorCode(again)).toBe('nothing_to_bill')
    expect(await entriesOf(ana.cookie)).toHaveLength(2)

    const billed = data.purchases.find((purchase) => purchase.billed)
    expect(billed).toBeDefined()
    const edit = await patch(`/shopping/purchases/${billed?.id}`, { total: 1 }, ana.cookie)
    expect(edit.status).toBe(409)
    expect(await errorCode(edit)).toBe('purchase_billed')
  })

  it('bills again after the expense is deleted', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 2000, total: 1000 }, ana.cookie)
    await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)
    const [entry] = await entriesOf(ana.cookie)
    expect(entry).toBeDefined()
    const state1 = (await (await api('/state', {}, ana.cookie)).json()) as { entries: { id: string }[] }
    expect((await del(`/entries/${state1.entries[0]?.id}`, ana.cookie)).status).toBe(204)
    const res = await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)
    expect(res.status).toBe(201)
  })

  it('never bills the same purchases twice when two people submit together', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 1000 }, ana.cookie)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 700 }, bia.cookie)
    const body = { memberIds: [ana.id, bia.id], date: '2026-12-31' }
    const results = await Promise.all([ana, bia, ana].map((person) => post(`/shopping/lists/${list.id}/bill`, body, person.cookie)))
    expect(results.map((res) => res.status).sort()).toEqual([201, 409, 409])
    const entries = await entriesOf(ana.cookie)
    expect(entries.map((entry) => entry.amount).sort()).toEqual([1000, 700])
    expect((await state(ana.cookie)).purchases.every((purchase) => purchase.billed)).toBe(true)
  })

  it('refuses to bill or change purchases that changed after they were read', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    const purchase = (await (await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 1000 }, ana.cookie)).json()) as ShoppingPurchase
    const [stale] = await listBillable(env.DB, 'g1', list.id)
    await patch(`/shopping/purchases/${purchase.id}`, { total: 1500 }, ana.cookie)
    const stamp = new Date().toISOString()
    const entry = buildEntry({ kind: 'expense', description: 'Compras', amount: 1000, paidBy: ana.id, date: '2026-12-31', split: { mode: 'equal', memberIds: [ana.id] } }, 'e1', stamp, stamp)
    expect(await billPurchases(env.DB, 'g1', [{ entry, billable: stale! }], ana.userId)).toBe(false)
    expect(await entriesOf(ana.cookie)).toHaveLength(0)

    await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)
    expect(await updatePurchase(env.DB, 'g1', purchase.id, { total_cents: 1 })).toBe(false)
    expect(await deletePurchase(env.DB, 'g1', purchase.id, stamp)).toBe(false)
    expect((await state(ana.cookie)).purchases).toMatchObject([{ id: purchase.id, total: 1500, billed: true }])
  })

  it('validates members, archived lists and unknown lists', async () => {
    const { ana, owner } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 2000, total: 1000 }, ana.cookie)
    expect((await post(`/shopping/lists/${list.id}/bill`, { memberIds: [], date: '2026-12-31' }, ana.cookie)).status).toBe(400)
    expect((await post(`/shopping/lists/${list.id}/bill`, { memberIds: ['nope'], date: '2026-12-31' }, ana.cookie)).status).toBe(400)
    expect((await post('/shopping/lists/nope/bill', { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)).status).toBe(404)
    expect((await post(`/shopping/lists/${list.id}/archive`, {}, owner.cookie)).status).toBeLessThan(300)
    expect((await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)).status).toBe(409)
  })
})

describe('resending the same purchase', () => {
  it('keeps a single purchase, with the latest content', async () => {
    const { ana, bia } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    const other = await newItem(ana.cookie, list.id, { name: 'Feijão' })
    const id = crypto.randomUUID()
    const path = `/shopping/items/${item.id}/purchases`
    expect((await post(path, { id, quantity: 2000, total: null }, ana.cookie)).status).toBe(201)
    const again = await post(path, { id, quantity: 2000, total: 1500 }, ana.cookie)
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ id, itemId: item.id, total: 1500, canEdit: true })
    expect((await state()).purchases).toHaveLength(1)
    expect(await errorCode(await post(path, { id, quantity: 1, total: 1 }, bia.cookie))).toBe('already_removed')
    expect(await errorCode(await post(`/shopping/items/${other.id}/purchases`, { id, quantity: 1, total: 1 }, ana.cookie))).toBe('already_removed')
    const together = crypto.randomUUID()
    const results = await Promise.all([1, 2, 3].map(() => post(path, { id: together, quantity: 1, total: 1 }, ana.cookie)))
    expect(results.every((res) => res.ok)).toBe(true)
    expect((await state()).purchases).toHaveLength(2)
    expect((await del(`/shopping/purchases/${id}`, ana.cookie)).status).toBe(204)
    expect(await errorCode(await post(path, { id, quantity: 2000, total: null }, ana.cookie))).toBe('already_removed')
  })

  it('refuses to change a purchase that already became an expense', async () => {
    const { ana } = await setup()
    const list = await newList(ana.cookie)
    const item = await newItem(ana.cookie, list.id)
    const id = crypto.randomUUID()
    const body = { id, quantity: 2000, total: 1500 }
    await post(`/shopping/items/${item.id}/purchases`, body, ana.cookie)
    await post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)
    expect(await errorCode(await post(`/shopping/items/${item.id}/purchases`, { ...body, total: 9 }, ana.cookie))).toBe('purchase_changed')
    expect((await state(ana.cookie)).purchases).toMatchObject([{ id, total: 1500, billed: true }])
  })
})

describe('archived events are read only', () => {
  async function archivedEvent() {
    const people = await setup()
    const { ana, owner } = people
    const event = (await (await post('/shopping/events', { name: 'Viagem' }, ana.cookie)).json()) as ShoppingEvent
    const list = await newList(ana.cookie, { eventId: event.id })
    const item = await newItem(ana.cookie, list.id)
    const purchase = (await (await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 900 }, ana.cookie)).json()) as ShoppingPurchase
    const loose = await newList(ana.cookie, { name: 'Solta' })
    const looseItem = await newItem(ana.cookie, loose.id)
    expect((await post(`/shopping/events/${event.id}/archive`, {}, owner.cookie)).status).toBe(204)
    return { ...people, event, list, item, purchase, loose, looseItem }
  }

  it('blocks items, assignees, purchases and billing', async () => {
    const { ana, event, list, item, purchase, loose, looseItem } = await archivedEvent()
    const blocked = [
      post(`/shopping/lists/${list.id}/items`, itemBody(), ana.cookie),
      patch(`/shopping/items/${item.id}`, { name: 'Outro' }, ana.cookie),
      del(`/shopping/items/${item.id}`, ana.cookie),
      put(`/shopping/items/${item.id}/assignees/me`, ana.cookie),
      del(`/shopping/items/${item.id}/assignees/me`, ana.cookie),
      post(`/shopping/items/${item.id}/purchases`, { quantity: 1, total: 1 }, ana.cookie),
      patch(`/shopping/purchases/${purchase.id}`, { total: 1 }, ana.cookie),
      del(`/shopping/purchases/${purchase.id}`, ana.cookie),
      post(`/shopping/lists/${list.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie),
      patch(`/shopping/items/${looseItem.id}`, { listId: list.id }, ana.cookie),
      post('/shopping/lists', { name: 'Nova', eventId: event.id }, ana.cookie),
      patch(`/shopping/lists/${loose.id}`, { eventId: event.id }, ana.cookie),
    ]
    for (const res of await Promise.all(blocked)) {
      expect(res.status).toBe(409)
      expect(await errorCode(res)).toBe('archived')
    }
    expect((await state()).purchases).toMatchObject([{ id: purchase.id, total: 900 }])
  })

  it('still lets a list leave the event, be copied and be used again', async () => {
    const { ana, owner, event, list, item } = await archivedEvent()
    const copy = (await (await post(`/shopping/lists/${list.id}/duplicate`, {}, ana.cookie)).json()) as ShoppingList
    expect(copy.eventId).toBeNull()
    expect((await patch(`/shopping/lists/${list.id}`, { name: 'Renomeada', eventId: event.id }, ana.cookie)).status).toBe(200)
    expect((await patch(`/shopping/lists/${list.id}`, { eventId: null }, ana.cookie)).status).toBe(200)
    expect((await patch(`/shopping/items/${item.id}`, { name: 'Outro' }, ana.cookie)).status).toBe(200)
    expect((await patch(`/shopping/lists/${list.id}`, { eventId: event.id }, ana.cookie)).status).toBe(409)
    expect((await post(`/shopping/events/${event.id}/unarchive`, {}, owner.cookie)).status).toBe(204)
    expect((await patch(`/shopping/lists/${list.id}`, { eventId: event.id }, ana.cookie)).status).toBe(200)
    expect((await patch(`/shopping/items/${item.id}`, { name: 'De volta' }, ana.cookie)).status).toBe(200)
  })
})
