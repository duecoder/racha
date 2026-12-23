import { Hono } from 'hono'
import type { Context } from 'hono'
import { memberOwner, syncPhotos } from './avatars'
import { loadShoppingState } from './shopping'
import { LIMITS } from '../shared/contract'
import type { Entry, EntryInput, Member } from '../shared/contract'
import {
  countEntries,
  deleteEntry,
  existingMemberIds,
  findEntryOwnership,
  findMemberOwnership,
  findReceipt,
  insertEntry,
  isUniqueViolation,
  removeReceipt,
  renameMember,
  replaceEntry,
  saveReceipt,
  setAvatar,
  setPriorityReceiver,
  touchPresence,
} from './db'
import { buildEntry, normalizeInput, referencedIds } from './entries'
import type { NormalizedInput } from './entries'
import { HttpError, alreadyRemoved } from './errors'
import { canEditEntry, canEditMember } from './permissions'
import { avatarSchema, entrySchema, memberSchema, prioritySchema, receiptSchema } from './schemas'
import { ctxOf, viewerOf } from './session'
import type { AppEnv } from './session'
import { buildState } from './state'
import { cleanName, json } from './validate'

export const dataRoutes = new Hono<AppEnv>()

function assertMembersExist(input: EntryInput, found: Set<string>): void {
  if (referencedIds(input).some((id) => !found.has(id))) {
    throw new HttpError(400, 'unknown_member', 'Alguma pessoa informada não existe')
  }
}

function gid(c: Context<AppEnv>): string {
  return ctxOf(c).group.id
}

function forbidden(): HttpError {
  return new HttpError(403, 'forbidden', 'Você não tem permissão para fazer isso')
}

async function assertCanEditMember(c: Context<AppEnv>, id: string): Promise<void> {
  const row = await findMemberOwnership(c.env.DB, gid(c), id)
  if (!row) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  if (!canEditMember(row, viewerOf(c))) throw new HttpError(403, 'forbidden', 'Só a própria pessoa pode alterar este perfil')
}

async function loadEditableEntry(c: Context<AppEnv>, id: string, expenseOnly = false) {
  const row = await findEntryOwnership(c.env.DB, gid(c), id)
  if (!row || (expenseOnly && row.kind !== 'expense')) {
    throw new HttpError(404, 'not_found', expenseOnly ? 'Despesa não encontrada' : 'Lançamento não encontrado')
  }
  if (!canEditEntry(row, viewerOf(c))) throw forbidden()
  return row
}

dataRoutes.get('/state', async (c) => {
  const { group, viewer, isOwner } = ctxOf(c)
  const state = await buildState(c.env.DB, group.name, viewer, group.id)
  return c.json({ ...state, ...(group.archived ? { archived: true as const } : {}), viewer: { memberId: viewer.memberId, isOwner } })
})

dataRoutes.get('/export', async (c) => {
  const { group } = ctxOf(c)
  const state = await buildState(c.env.DB, group.name, undefined, group.id)
  const day = new Date().toISOString().slice(0, 10)
  c.header('Content-Disposition', `attachment; filename="racha-${day}.json"`)
  const shopping = await loadShoppingState(c.env.DB, group.id, undefined, false)
  return c.json({ ...state, shopping })
})

dataRoutes.patch('/members/:id', json(memberSchema), async (c) => {
  const name = cleanName(c.req.valid('json').name)
  const id = c.req.param('id')
  await assertCanEditMember(c, id)
  try {
    if (!(await renameMember(c.env.DB, gid(c), id, name))) {
      throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
    }
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
    throw error
  }
  const member: Member = { id, name }
  return c.json(member)
})

dataRoutes.put('/members/:id/avatar', json(avatarSchema), async (c) => {
  await assertCanEditMember(c, c.req.param('id'))
  if (!(await setAvatar(c.env.DB, gid(c), c.req.param('id'), c.req.valid('json').image))) {
    throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  }
  await syncPhotos(c.env.DB, await memberOwner(c.env.DB, c.req.param('id')), c.req.valid('json'))
  return c.body(null, 204)
})

dataRoutes.delete('/members/:id/avatar', async (c) => {
  await assertCanEditMember(c, c.req.param('id'))
  if (!(await setAvatar(c.env.DB, gid(c), c.req.param('id'), null))) {
    throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  }
  await syncPhotos(c.env.DB)
  return c.body(null, 204)
})

dataRoutes.put('/members/:id/priority', json(prioritySchema), async (c) => {
  const id = c.req.param('id')
  await assertCanEditMember(c, id)
  const { receiverId } = c.req.valid('json')
  if (receiverId !== null) {
    if (receiverId === id) throw new HttpError(422, 'invalid_priority', 'A pessoa não pode ser o próprio recebedor')
    if (!(await existingMemberIds(c.env.DB, gid(c), [receiverId])).has(receiverId)) {
      throw new HttpError(400, 'unknown_member', 'Alguma pessoa informada não existe')
    }
  }
  if (!(await setPriorityReceiver(c.env.DB, gid(c), id, receiverId))) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  return c.body(null, 204)
})

dataRoutes.post('/presence', async (c) => {
  const now = Math.floor(Date.now() / 1000)
  const online = await touchPresence(c.env.DB, gid(c), viewerOf(c).memberId, now, LIMITS.presenceWindowSeconds)
  return c.json({ online })
})

async function overwriteOwnEntry(c: Context<AppEnv>, input: NormalizedInput, id: string): Promise<Entry | null> {
  const saved = await findEntryOwnership(c.env.DB, gid(c), id)
  if (!saved || saved.created_by_user !== viewerOf(c).userId) return null
  const entry = buildEntry(input, id, saved.created_at, new Date().toISOString())
  await replaceEntry(c.env.DB, gid(c), entry)
  return entry
}

dataRoutes.post('/entries', json(entrySchema), async (c) => {
  const body = c.req.valid('json')
  const input = normalizeInput(body)
  const db = c.env.DB
  const [total, found, saved] = await Promise.all([
    countEntries(db, gid(c)),
    existingMemberIds(db, gid(c), referencedIds(input)),
    body.id ? findEntryOwnership(db, gid(c), body.id) : null,
  ])
  assertMembersExist(input, found)
  if (body.id && saved) {
    const entry = await overwriteOwnEntry(c, input, body.id)
    if (!entry) throw alreadyRemoved()
    return c.json({ ...entry, canEdit: true })
  }
  if (total >= LIMITS.maxEntries) {
    throw new HttpError(422, 'too_many_entries', `O grupo aceita até ${LIMITS.maxEntries} lançamentos`)
  }
  const now = new Date().toISOString()
  const entry: Entry = buildEntry(input, body.id ?? crypto.randomUUID(), now, now)
  try {
    await insertEntry(db, gid(c), entry, viewerOf(c).userId)
  } catch (error) {
    if (!body.id || !isUniqueViolation(error)) throw error
    const replayed = await overwriteOwnEntry(c, input, body.id)
    if (!replayed) throw alreadyRemoved()
    return c.json({ ...replayed, canEdit: true })
  }
  return c.json({ ...entry, canEdit: true }, 201)
})

dataRoutes.put('/entries/:id', json(entrySchema), async (c) => {
  const id = c.req.param('id')
  const input = normalizeInput(c.req.valid('json'))
  const [owned, found] = await Promise.all([loadEditableEntry(c, id), existingMemberIds(c.env.DB, gid(c), referencedIds(input))])
  assertMembersExist(input, found)
  const entry = buildEntry(input, id, owned.created_at, new Date().toISOString())
  await replaceEntry(c.env.DB, gid(c), entry)
  return c.json({ ...entry, canEdit: true })
})

dataRoutes.delete('/entries/:id', async (c) => {
  await loadEditableEntry(c, c.req.param('id'))
  if (!(await deleteEntry(c.env.DB, gid(c), c.req.param('id'), new Date().toISOString()))) {
    throw new HttpError(404, 'not_found', 'Lançamento não encontrado')
  }
  return c.body(null, 204)
})

dataRoutes.put('/entries/:id/receipt', json(receiptSchema), async (c) => {
  const id = c.req.param('id')
  await loadEditableEntry(c, id)
  await saveReceipt(c.env.DB, id, c.req.valid('json').image, new Date().toISOString())
  return c.body(null, 204)
})

dataRoutes.get('/entries/:id/receipt', async (c) => {
  const image = await findReceipt(c.env.DB, gid(c), c.req.param('id'))
  if (!image) throw new HttpError(404, 'not_found', 'Nota não encontrada')
  return c.json({ image })
})

dataRoutes.delete('/entries/:id/receipt', async (c) => {
  const id = c.req.param('id')
  await loadEditableEntry(c, id)
  await removeReceipt(c.env.DB, id)
  return c.body(null, 204)
})
