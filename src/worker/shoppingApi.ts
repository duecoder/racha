import { Hono } from 'hono'
import type { Context } from 'hono'
import { LIMITS } from '../shared/contract'
import type { ShoppingBillResult, ShoppingPurchase } from '../shared/contract'
import { findTemplate } from '../shared/shoppingTemplates'
import { countEntries, existingMemberIds, isUniqueViolation } from './db'
import { buildEntry, normalizeInput } from './entries'
import { HttpError, alreadyRemoved } from './errors'
import {
  applyTemplate,
  billPurchases,
  unarchiveEvent,
  clearAssignee,
  countListItems,
  deleteEvent,
  deleteItem,
  deleteList,
  deletePurchase,
  duplicateList,
  findEvent,
  findItem,
  findList,
  findPurchase,
  findPurchaseView,
  findWritableList,
  insertEvent,
  insertItem,
  insertList,
  insertPurchase,
  listBillable,
  loadShoppingState,
  nextSortOrder,
  setArchived,
  setAssignee,
  updatePurchase,
  updateRow,
} from './shopping'
import type { Writable } from './shopping'
import { canEditPurchase } from './permissions'
import {
  shoppingBillSchema,
  shoppingDuplicateSchema,
  shoppingEventPatchSchema,
  shoppingEventSchema,
  shoppingItemPatchSchema,
  shoppingItemSchema,
  shoppingListPatchSchema,
  shoppingListSchema,
  shoppingPurchaseCreateSchema,
  shoppingPurchasePatchSchema,
} from './schemas'
import { authOf, ctxOf, viewerOf } from './session'
import type { AppEnv } from './session'
import { cleanName, json } from './validate'

export const shoppingRoutes = new Hono<AppEnv>()

type Ctx = Context<AppEnv>

function gid(c: Ctx): string {
  return ctxOf(c).group.id
}

function now(): string {
  return new Date().toISOString()
}

function assertManager(c: Ctx): void {
  const { isOwner, viewer } = ctxOf(c)
  if (!isOwner && !viewer.isAdmin) throw new HttpError(403, 'forbidden', 'Só o dono do grupo pode fazer isso')
}

function notFound(what: string): HttpError {
  return new HttpError(404, 'not_found', `${what} não encontrado`)
}

function tooMany(what: string, limit: number): HttpError {
  return new HttpError(422, `too_many_${what}`, `O limite é de ${limit} por ${what === 'items' ? 'lista' : what === 'purchases' ? 'item' : 'grupo'}`)
}

function archived(message = 'Este item está arquivado e só pode ser lido'): HttpError {
  return new HttpError(409, 'archived', message)
}

function changedMeanwhile(): HttpError {
  return new HttpError(409, 'purchase_changed', 'As compras mudaram enquanto você salvava. Confira e tente de novo.')
}

function text(raw: string | null | undefined, max: number): string | null {
  const value = (raw ?? '').trim().replace(/[ \t]+/g, ' ')
  if (value === '') return null
  if (value.length > max) throw new HttpError(422, 'invalid_text', `O texto deve ter até ${max} caracteres`)
  return value
}

function itemName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > LIMITS.itemNameMax) {
    throw new HttpError(422, 'invalid_name', `O nome deve ter de 1 a ${LIMITS.itemNameMax} caracteres`)
  }
  return name
}

function assertDates(start: string | null, end: string | null): void {
  if (start && end && end < start) throw new HttpError(422, 'invalid_dates', 'A data final não pode ser anterior à inicial')
}

shoppingRoutes.get('/', async (c) => {
  const { viewer, isOwner } = ctxOf(c)
  return c.json(await loadShoppingState(c.env.DB, gid(c), viewer, isOwner))
})

shoppingRoutes.post('/events', json(shoppingEventSchema), async (c) => {
  const input = c.req.valid('json')
  const values = {
    name: cleanName(input.name),
    location: text(input.location, LIMITS.descriptionMax),
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    budget: input.budget ?? null,
  }
  assertDates(values.startDate, values.endDate)
  const id = crypto.randomUUID()
  if (!(await insertEvent(c.env.DB, gid(c), id, values, authOf(c).userId, now()))) throw tooMany('events', LIMITS.shoppingEventsPerGroup)
  return c.json(await findEvent(c.env.DB, gid(c), id), 201)
})

shoppingRoutes.patch('/events/:id', json(shoppingEventPatchSchema), async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  const event = await findEvent(db, gid(c), id)
  if (!event) throw notFound('Evento')
  if (event.archived) throw archived()
  const input = c.req.valid('json')
  const sets: Writable = {}
  if (input.name !== undefined) sets.name = cleanName(input.name)
  if (input.location !== undefined) sets.location = text(input.location, LIMITS.descriptionMax)
  if (input.startDate !== undefined) sets.start_date = input.startDate
  if (input.endDate !== undefined) sets.end_date = input.endDate
  if (input.budget !== undefined) sets.budget_cents = input.budget
  assertDates(input.startDate !== undefined ? input.startDate : (event.startDate ?? null), input.endDate !== undefined ? input.endDate : (event.endDate ?? null))
  await updateRow(db, 'shopping_events', gid(c), id, sets)
  return c.json(await findEvent(db, gid(c), id))
})

shoppingRoutes.post('/events/:id/archive', async (c) => {
  assertManager(c)
  if (!(await findEvent(c.env.DB, gid(c), c.req.param('id')))) throw notFound('Evento')
  await setArchived(c.env.DB, 'shopping_events', gid(c), c.req.param('id'), now())
  return c.body(null, 204)
})

shoppingRoutes.post('/events/:id/unarchive', async (c) => {
  assertManager(c)
  if (!(await findEvent(c.env.DB, gid(c), c.req.param('id')))) throw notFound('Evento')
  if ((await unarchiveEvent(c.env.DB, gid(c), c.req.param('id'))) === 'template_in_use') {
    throw new HttpError(409, 'template_in_use', 'Já existe um evento ativo criado a partir deste modelo. Arquive-o antes de reativar este.')
  }
  return c.body(null, 204)
})

shoppingRoutes.delete('/events/:id', async (c) => {
  assertManager(c)
  if (!(await findEvent(c.env.DB, gid(c), c.req.param('id')))) throw notFound('Evento')
  await deleteEvent(c.env.DB, gid(c), c.req.param('id'), now())
  return c.body(null, 204)
})

async function assertEventInGroup(c: Ctx, eventId: string | null | undefined): Promise<void> {
  if (!eventId) return
  const event = await findEvent(c.env.DB, gid(c), eventId)
  if (!event) throw new HttpError(422, 'invalid_event', 'O evento informado não pertence a este grupo')
  if (event.archived) throw archived('Este evento está arquivado e não aceita listas')
}

shoppingRoutes.post('/lists', json(shoppingListSchema), async (c) => {
  const input = c.req.valid('json')
  await assertEventInGroup(c, input.eventId)
  const values = { name: cleanName(input.name), description: text(input.description, LIMITS.shoppingTextMax), eventId: input.eventId ?? null, dueDate: input.dueDate ?? null }
  const id = crypto.randomUUID()
  if (!(await insertList(c.env.DB, gid(c), id, values, authOf(c).userId, now()))) throw tooMany('lists', LIMITS.shoppingListsPerGroup)
  return c.json(await findList(c.env.DB, gid(c), id), 201)
})

shoppingRoutes.patch('/lists/:id', json(shoppingListPatchSchema), async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  const list = await findList(db, gid(c), id)
  if (!list) throw notFound('Lista')
  if (list.archived) throw archived()
  const input = c.req.valid('json')
  if (input.eventId !== list.eventId) await assertEventInGroup(c, input.eventId)
  const sets: Writable = {}
  if (input.name !== undefined) sets.name = cleanName(input.name)
  if (input.description !== undefined) sets.description = text(input.description, LIMITS.shoppingTextMax)
  if (input.eventId !== undefined && input.eventId !== list.eventId) {
    sets.event_id = input.eventId
    sets.template_key = null
  }
  if (input.dueDate !== undefined) sets.due_date = input.dueDate
  await updateRow(db, 'shopping_lists', gid(c), id, sets)
  return c.json(await findList(db, gid(c), id))
})

shoppingRoutes.post('/lists/:id/archive', async (c) => {
  assertManager(c)
  if (!(await findList(c.env.DB, gid(c), c.req.param('id')))) throw notFound('Lista')
  await setArchived(c.env.DB, 'shopping_lists', gid(c), c.req.param('id'), now())
  return c.body(null, 204)
})

shoppingRoutes.post('/lists/:id/unarchive', async (c) => {
  assertManager(c)
  if (!(await findList(c.env.DB, gid(c), c.req.param('id')))) throw notFound('Lista')
  await setArchived(c.env.DB, 'shopping_lists', gid(c), c.req.param('id'), null)
  return c.body(null, 204)
})

shoppingRoutes.delete('/lists/:id', async (c) => {
  assertManager(c)
  if (!(await findList(c.env.DB, gid(c), c.req.param('id')))) throw notFound('Lista')
  await deleteList(c.env.DB, gid(c), c.req.param('id'), now())
  return c.body(null, 204)
})

shoppingRoutes.post('/lists/:id/duplicate', json(shoppingDuplicateSchema), async (c) => {
  const db = c.env.DB
  const source = await findList(db, gid(c), c.req.param('id'))
  if (!source) throw notFound('Lista')
  const requested = c.req.valid('json').name
  const suffix = ' (cópia)'
  const name = requested !== undefined ? cleanName(requested) : cleanName(`${source.name.slice(0, LIMITS.nameMax - suffix.length).trimEnd()}${suffix}`)
  const id = crypto.randomUUID()
  if (!(await duplicateList(db, gid(c), source.id, id, name, authOf(c).userId, now()))) throw tooMany('lists', LIMITS.shoppingListsPerGroup)
  return c.json(await findList(db, gid(c), id), 201)
})

shoppingRoutes.post('/lists/:id/items', json(shoppingItemSchema), async (c) => {
  const db = c.env.DB
  const target = await findWritableList(db, gid(c), c.req.param('id'))
  if (!target) throw notFound('Lista')
  if (target.readOnly) throw archived()
  const list = target.list
  const input = c.req.valid('json')
  const values = {
    name: itemName(input.name),
    category: input.category,
    quantity: input.quantity,
    unit: input.unit,
    notes: text(input.notes, LIMITS.shoppingNotesMax),
    optional: input.optional ?? false,
    state: input.state ?? ('active' as const),
  }
  const id = crypto.randomUUID()
  if (!(await insertItem(db, gid(c), list.id, id, values, authOf(c).userId, now()))) throw tooMany('items', LIMITS.shoppingItemsPerList)
  return c.json((await findItem(db, gid(c), id))?.item, 201)
})

shoppingRoutes.patch('/items/:id', json(shoppingItemPatchSchema), async (c) => {
  const db = c.env.DB
  const id = c.req.param('id')
  const found = await findItem(db, gid(c), id)
  if (!found) throw notFound('Item')
  if (found.readOnly) throw archived()
  const input = c.req.valid('json')
  const sets: Writable = {}
  if (input.name !== undefined) sets.name = itemName(input.name)
  if (input.category !== undefined) sets.category = input.category
  if (input.quantity !== undefined) sets.quantity_milli = input.quantity
  if (input.unit !== undefined) sets.unit = input.unit
  if (input.notes !== undefined) sets.notes = text(input.notes, LIMITS.shoppingNotesMax)
  if (input.optional !== undefined) sets.optional = input.optional ? 1 : 0
  if (input.state !== undefined) sets.state = input.state
  if (input.listId !== undefined && input.listId !== found.item.listId) {
    const target = await findWritableList(db, gid(c), input.listId)
    if (!target) throw notFound('Lista')
    if (target.readOnly) throw archived()
    if ((await countListItems(db, target.list.id)) >= LIMITS.shoppingItemsPerList) throw tooMany('items', LIMITS.shoppingItemsPerList)
    sets.list_id = target.list.id
    sets.sort_order = await nextSortOrder(db, target.list.id)
  }
  sets.updated_at = now()
  await updateRow(db, 'shopping_items', gid(c), id, sets)
  return c.json((await findItem(db, gid(c), id))?.item)
})

shoppingRoutes.delete('/items/:id', async (c) => {
  const found = await findItem(c.env.DB, gid(c), c.req.param('id'))
  if (!found) throw notFound('Item')
  if (found.readOnly) throw archived()
  await deleteItem(c.env.DB, gid(c), c.req.param('id'), now())
  return c.body(null, 204)
})

function memberOf(c: Ctx): string {
  const memberId = viewerOf(c).memberId
  if (memberId === null) throw new HttpError(403, 'forbidden', 'Só quem está no grupo pode fazer isso')
  return memberId
}

shoppingRoutes.put('/items/:id/assignees/me', async (c) => {
  const memberId = memberOf(c)
  const found = await findItem(c.env.DB, gid(c), c.req.param('id'))
  if (!found) throw notFound('Item')
  if (found.readOnly) throw archived()
  await setAssignee(c.env.DB, found.item.id, memberId, now())
  return c.body(null, 204)
})

shoppingRoutes.delete('/items/:id/assignees/me', async (c) => {
  const memberId = memberOf(c)
  const found = await findItem(c.env.DB, gid(c), c.req.param('id'))
  if (!found) throw notFound('Item')
  if (found.readOnly) throw archived()
  await clearAssignee(c.env.DB, found.item.id, memberId)
  return c.body(null, 204)
})

async function purchaseMember(c: Ctx, requested: string | undefined): Promise<string> {
  const memberId = requested ?? viewerOf(c).memberId
  return assertPurchaseMember(memberId, await existingMemberIds(c.env.DB, gid(c), memberId ? [memberId] : []))
}

function assertPurchaseMember(memberId: string | null, found: Set<string>): string {
  if (memberId === null) throw new HttpError(400, 'member_required', 'Informe quem comprou')
  if (!found.has(memberId)) throw new HttpError(400, 'unknown_member', 'Alguma pessoa informada não existe')
  return memberId
}

async function overwriteOwnPurchase(c: Ctx, itemId: string, id: string, values: { memberId: string; quantity: number | null; total: number | null }): Promise<ShoppingPurchase | null> {
  const { viewer, isOwner } = ctxOf(c)
  const saved = await findPurchase(c.env.DB, gid(c), id, viewer, isOwner)
  if (!saved || saved.itemId !== itemId || saved.createdByUser !== viewer.userId) throw alreadyRemoved()
  const sets: Writable = { quantity_milli: values.quantity, total_cents: values.total, member_id: values.memberId }
  if (!(await updatePurchase(c.env.DB, gid(c), id, sets))) throw changedMeanwhile()
  return findPurchaseView(c.env.DB, gid(c), id, viewer, isOwner)
}

shoppingRoutes.post('/items/:id/purchases', json(shoppingPurchaseCreateSchema), async (c) => {
  const db = c.env.DB
  const { viewer, isOwner } = ctxOf(c)
  const input = c.req.valid('json')
  const requested = input.memberId ?? viewer.memberId
  const [found, members, saved] = await Promise.all([
    findItem(db, gid(c), c.req.param('id')),
    existingMemberIds(db, gid(c), requested ? [requested] : []),
    input.id ? findPurchase(db, gid(c), input.id, viewer, isOwner) : null,
  ])
  if (!found) throw notFound('Item')
  if (found.readOnly) throw archived()
  if (found.item.state !== 'active') throw new HttpError(409, 'item_not_active', 'Este item está marcado como já temos ou cancelado')
  const memberId = assertPurchaseMember(requested, members)
  const createdAt = now()
  const userId = authOf(c).userId
  const id = input.id ?? crypto.randomUUID()
  const values = { memberId, quantity: input.quantity, total: input.total }
  if (saved) return c.json(await overwriteOwnPurchase(c, found.item.id, id, values))
  try {
    if (!(await insertPurchase(db, gid(c), found.item.id, id, values, userId, createdAt))) throw tooMany('purchases', LIMITS.shoppingPurchasesPerItem)
  } catch (error) {
    if (!input.id || !isUniqueViolation(error)) throw error
    return c.json(await overwriteOwnPurchase(c, found.item.id, id, values))
  }
  const created: ShoppingPurchase = {
    id,
    itemId: found.item.id,
    ...values,
    createdAt,
    billed: false,
    canEdit: canEditPurchase({ created_by_user: userId, member_id: memberId }, viewer, isOwner),
  }
  return c.json(created, 201)
})

async function loadEditablePurchase(c: Ctx) {
  const { viewer, isOwner } = ctxOf(c)
  const found = await findPurchase(c.env.DB, gid(c), c.req.param('id') ?? '', viewer, isOwner)
  if (!found) throw notFound('Compra')
  if (found.readOnly) throw archived()
  if (found.billed) throw new HttpError(409, 'purchase_billed', 'Esta compra já foi lançada no Racha. Edite ou exclua a despesa lá.')
  if (!canEditPurchase({ created_by_user: found.createdByUser, member_id: found.purchase.memberId }, viewer, isOwner)) {
    throw new HttpError(403, 'forbidden', 'Você não tem permissão para fazer isso')
  }
  return found
}

shoppingRoutes.patch('/purchases/:id', json(shoppingPurchasePatchSchema), async (c) => {
  const { viewer, isOwner } = ctxOf(c)
  const found = await loadEditablePurchase(c)
  const input = c.req.valid('json')
  const sets: Writable = {}
  if (input.quantity !== undefined) sets.quantity_milli = input.quantity
  if (input.total !== undefined) sets.total_cents = input.total
  if (input.memberId !== undefined) sets.member_id = await purchaseMember(c, input.memberId)
  if (!(await updatePurchase(c.env.DB, gid(c), found.purchase.id, sets))) throw changedMeanwhile()
  return c.json(await findPurchaseView(c.env.DB, gid(c), found.purchase.id, viewer, isOwner))
})

shoppingRoutes.delete('/purchases/:id', async (c) => {
  const found = await loadEditablePurchase(c)
  if (!(await deletePurchase(c.env.DB, gid(c), found.purchase.id, now()))) throw changedMeanwhile()
  return c.body(null, 204)
})

shoppingRoutes.post('/lists/:id/bill', json(shoppingBillSchema), async (c) => {
  const db = c.env.DB
  const target = await findWritableList(db, gid(c), c.req.param('id'))
  if (!target) throw notFound('Lista')
  if (target.readOnly) throw archived()
  const list = target.list
  const input = c.req.valid('json')
  const participants = [...new Set(input.memberIds)]
  const [found, groups, total] = await Promise.all([existingMemberIds(db, gid(c), participants), listBillable(db, gid(c), list.id), countEntries(db, gid(c))])
  if (participants.some((memberId) => !found.has(memberId))) throw new HttpError(400, 'unknown_member', 'Alguma pessoa informada não existe')
  if (groups.length === 0) throw new HttpError(409, 'nothing_to_bill', 'Não há compras com preço para lançar')
  if (total + groups.length > LIMITS.maxEntries) {
    throw new HttpError(422, 'too_many_entries', `O grupo aceita até ${LIMITS.maxEntries} lançamentos`)
  }
  const stamp = now()
  const bills = groups.map((billable) => {
    const normalized = normalizeInput({
      kind: 'expense',
      description: `Compras: ${list.name}`.slice(0, LIMITS.descriptionMax),
      amount: billable.total,
      paidBy: billable.memberId,
      date: input.date,
      split: { mode: 'equal', memberIds: participants },
    })
    return { entry: buildEntry(normalized, crypto.randomUUID(), stamp, stamp), billable }
  })
  if (!(await billPurchases(db, gid(c), bills, authOf(c).userId))) throw changedMeanwhile()
  const amount = groups.reduce((sum, group) => sum + group.total, 0)
  const result: ShoppingBillResult = { entries: groups.length, amount }
  return c.json(result, 201)
})

shoppingRoutes.post('/templates/:key', async (c) => {
  const template = findTemplate(c.req.param('key'))
  if (!template) throw notFound('Modelo')
  let outcome
  try {
    outcome = await applyTemplate(c.env.DB, gid(c), template, authOf(c).userId, now())
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'conflict', 'Não foi possível criar agora. Tente de novo.')
    throw error
  }
  if (outcome === 'too_many_events') throw tooMany('events', LIMITS.shoppingEventsPerGroup)
  if (outcome === 'too_many_lists') throw tooMany('lists', LIMITS.shoppingListsPerGroup)
  return c.json({ eventId: outcome.eventId }, outcome.created ? 201 : 200)
})
