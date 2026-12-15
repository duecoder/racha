import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import type { ZodType } from 'zod'
import { LIMITS } from '../shared/contract'
import type { Entry, EntryInput, Member } from '../shared/contract'
import { authRoutes, meRoutes } from './accounts'
import { adminKey } from './auth'
import { listAttempts, releaseAttempts } from './attempts'
import {
  countEntries,
  countMembers,
  deleteEntry,
  existingMemberIds,
  findReceipt,
  findEntryOwnership,
  findMemberOwnership,
  insertEntry,
  insertMember,
  isUniqueViolation,
  removeReceipt,
  renameMember,
  replaceEntry,
  saveReceipt,
  setAvatar,
  setPriorityReceiver,
  touchPresence,
} from './db'
import type { Env } from './env'
import { buildEntry, normalizeInput, referencedIds } from './entries'
import { HttpError, errorBody } from './errors'
import { canEditEntry, canEditMember } from './permissions'
import { avatarSchema, entrySchema, memberSchema, prioritySchema, receiptSchema } from './schemas'
import { SCENARIOS } from '../shared/scenarios'
import { clearAll, clearSeed, seedScenario } from './seed'
import { authOf, csrf, loadAuth, requireAuth } from './session'
import type { AppEnv } from './session'
import { buildState } from './state'
import { countUsers } from './users'

const app = new Hono<AppEnv>().basePath('/api')

function json<T extends ZodType>(schema: T) {
  return zValidator('json', schema, (result) => {
    if (!result.success) {
      const issue = result.error.issues[0]
      const path = issue?.path.join('.') ?? ''
      const detail = path ? `${path}: ${issue?.message}` : (issue?.message ?? 'dados inválidos')
      throw new HttpError(400, 'invalid_request', `Dados inválidos (${detail})`)
    }
  })
}

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > LIMITS.nameMax) {
    throw new HttpError(422, 'invalid_name', `O nome deve ter de 1 a ${LIMITS.nameMax} caracteres`)
  }
  return name
}

async function assertMembersExist(db: Env['DB'], input: EntryInput): Promise<void> {
  const ids = referencedIds(input)
  const found = await existingMemberIds(db, ids)
  if (ids.some((id) => !found.has(id))) {
    throw new HttpError(400, 'unknown_member', 'Alguma pessoa informada não existe')
  }
}

app.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
})

const seedEnabled = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  if (c.env.SEED_ENABLED !== 'true') throw new HttpError(404, 'not_found', 'Rota não encontrada')
  await next()
})

const admin = new Hono<{ Bindings: Env }>()

admin.use('*', adminKey)

admin.get('/stats', async (c) => {
  const now = Math.floor(Date.now() / 1000)
  const [members, entries, users, attempts] = await Promise.all([
    countMembers(c.env.DB),
    countEntries(c.env.DB),
    countUsers(c.env.DB),
    listAttempts(c.env.DB, now),
  ])
  return c.json({ members, entries, users, trackedClients: attempts.length, lockedClients: attempts.filter((a) => a.lockedFor > 0).length })
})

admin.get('/export', async (c) => {
  const state = await buildState(c.env.DB, c.env.GROUP_NAME)
  c.header('Content-Disposition', `attachment; filename="racha-${new Date().toISOString().slice(0, 10)}.json"`)
  return c.json(state)
})

admin.get('/locks', async (c) => c.json({ clients: await listAttempts(c.env.DB, Math.floor(Date.now() / 1000)) }))

admin.delete('/locks', async (c) => c.json({ released: await releaseAttempts(c.env.DB, null) }))

admin.delete('/locks/:prefix', async (c) => {
  const prefix = c.req.param('prefix')
  if (!/^[0-9a-f]{6,32}$/.test(prefix)) {
    throw new HttpError(400, 'invalid_request', 'Prefixo inválido (6 a 32 caracteres hexadecimais)')
  }
  const released = await releaseAttempts(c.env.DB, prefix)
  if (released === 0) throw new HttpError(404, 'not_found', 'Nenhum cliente com esse prefixo')
  return c.json({ released })
})

admin.use('/seed', seedEnabled)
admin.use('/seed/*', seedEnabled)

admin.get('/seed', (c) => c.json({ scenarios: SCENARIOS.map(({ id, title, note }) => ({ id, title, note })) }))

admin.put('/seed/:id', async (c) => {
  const scenario = SCENARIOS.find((item) => item.id === c.req.param('id'))
  if (!scenario) throw new HttpError(404, 'not_found', 'Cenário não encontrado')
  return c.json(await seedScenario(c.env.DB, c.env.GROUP_NAME, scenario))
})

admin.delete('/seed/all', async (c) => c.json({ removed: await clearAll(c.env.DB) }))

admin.delete('/seed', async (c) => c.json({ removed: await clearSeed(c.env.DB) }))

app.route('/admin', admin)

app.use('*', csrf)

const tooLarge = (c: Context) => c.json(errorBody('payload_too_large', 'Requisição grande demais'), 413)
const smallBody = bodyLimit({ maxSize: LIMITS.bodyMaxBytes, onError: tooLarge })
const entryBody = bodyLimit({ maxSize: LIMITS.entryBodyMaxBytes, onError: tooLarge })
const receiptBody = bodyLimit({ maxSize: LIMITS.receiptBodyMaxBytes, onError: tooLarge })

app.use('*', (c, next) => {
  if (/^\/api\/entries\/[^/]+\/receipt$/.test(c.req.path)) return receiptBody(c, next)
  if (/^\/api\/entries(?:\/[^/]+)?$/.test(c.req.path)) return entryBody(c, next)
  return smallBody(c, next)
})

app.use('*', loadAuth)

app.route('/auth', authRoutes)

app.use('*', requireAuth)

app.route('/me', meRoutes)

function forbidden(): HttpError {
  return new HttpError(403, 'forbidden', 'Você não tem permissão para fazer isso')
}

async function assertCanEditMember(c: Context<AppEnv>, id: string): Promise<void> {
  const row = await findMemberOwnership(c.env.DB, id)
  if (!row) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  if (!canEditMember(row, authOf(c))) throw new HttpError(403, 'forbidden', 'Só a própria pessoa pode alterar este perfil')
}

async function loadEditableEntry(c: Context<AppEnv>, id: string, expenseOnly = false) {
  const row = await findEntryOwnership(c.env.DB, id)
  if (!row || (expenseOnly && row.kind !== 'expense')) {
    throw new HttpError(404, 'not_found', expenseOnly ? 'Despesa não encontrada' : 'Lançamento não encontrado')
  }
  if (!canEditEntry(row, authOf(c))) throw forbidden()
  return row
}

app.get('/state', async (c) => c.json(await buildState(c.env.DB, c.env.GROUP_NAME, authOf(c))))

app.get('/export', async (c) => {
  const state = await buildState(c.env.DB, c.env.GROUP_NAME)
  const day = new Date().toISOString().slice(0, 10)
  c.header('Content-Disposition', `attachment; filename="racha-${day}.json"`)
  return c.json(state)
})

app.post('/members', json(memberSchema), async (c) => {
  const name = cleanName(c.req.valid('json').name)
  if ((await countMembers(c.env.DB)) >= LIMITS.maxMembers) {
    throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  }
  const member: Member = { id: crypto.randomUUID(), name }
  try {
    await insertMember(c.env.DB, member, new Date().toISOString())
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
    throw error
  }
  return c.json(member, 201)
})

app.patch('/members/:id', json(memberSchema), async (c) => {
  const name = cleanName(c.req.valid('json').name)
  const id = c.req.param('id')
  await assertCanEditMember(c, id)
  try {
    if (!(await renameMember(c.env.DB, id, name))) {
      throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
    }
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
    throw error
  }
  const member: Member = { id, name }
  return c.json(member)
})

app.put('/members/:id/avatar', json(avatarSchema), async (c) => {
  await assertCanEditMember(c, c.req.param('id'))
  if (!(await setAvatar(c.env.DB, c.req.param('id'), c.req.valid('json').image))) {
    throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  }
  return c.body(null, 204)
})

app.delete('/members/:id/avatar', async (c) => {
  await assertCanEditMember(c, c.req.param('id'))
  if (!(await setAvatar(c.env.DB, c.req.param('id'), null))) {
    throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  }
  return c.body(null, 204)
})

app.put('/members/:id/priority', json(prioritySchema), async (c) => {
  const id = c.req.param('id')
  await assertCanEditMember(c, id)
  const { receiverId } = c.req.valid('json')
  if (receiverId !== null) {
    if (receiverId === id) throw new HttpError(422, 'invalid_priority', 'A pessoa não pode ser o próprio recebedor')
    if (!(await existingMemberIds(c.env.DB, [receiverId])).has(receiverId)) {
      throw new HttpError(400, 'unknown_member', 'Alguma pessoa informada não existe')
    }
  }
  if (!(await setPriorityReceiver(c.env.DB, id, receiverId))) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  return c.body(null, 204)
})

app.post('/presence', async (c) => {
  const now = Math.floor(Date.now() / 1000)
  const online = await touchPresence(c.env.DB, authOf(c).memberId, now, LIMITS.presenceWindowSeconds)
  return c.json({ online })
})

app.post('/entries', json(entrySchema), async (c) => {
  const input = normalizeInput(c.req.valid('json'))
  if ((await countEntries(c.env.DB)) >= LIMITS.maxEntries) {
    throw new HttpError(422, 'too_many_entries', `O grupo aceita até ${LIMITS.maxEntries} lançamentos`)
  }
  await assertMembersExist(c.env.DB, input)
  const now = new Date().toISOString()
  const entry: Entry = buildEntry(input, crypto.randomUUID(), now, now)
  await insertEntry(c.env.DB, entry, authOf(c).userId)
  return c.json({ ...entry, canEdit: true }, 201)
})

app.put('/entries/:id', json(entrySchema), async (c) => {
  const id = c.req.param('id')
  const input = normalizeInput(c.req.valid('json'))
  const owned = await loadEditableEntry(c, id)
  await assertMembersExist(c.env.DB, input)
  const entry = buildEntry(input, id, owned.created_at, new Date().toISOString())
  await replaceEntry(c.env.DB, entry)
  return c.json({ ...entry, canEdit: true })
})

app.delete('/entries/:id', async (c) => {
  await loadEditableEntry(c, c.req.param('id'))
  if (!(await deleteEntry(c.env.DB, c.req.param('id')))) {
    throw new HttpError(404, 'not_found', 'Lançamento não encontrado')
  }
  return c.body(null, 204)
})

app.put('/entries/:id/receipt', json(receiptSchema), async (c) => {
  const id = c.req.param('id')
  await loadEditableEntry(c, id, true)
  await saveReceipt(c.env.DB, id, c.req.valid('json').image, new Date().toISOString())
  return c.body(null, 204)
})

app.get('/entries/:id/receipt', async (c) => {
  const image = await findReceipt(c.env.DB, c.req.param('id'))
  if (!image) throw new HttpError(404, 'not_found', 'Nota não encontrada')
  return c.json({ image })
})

app.delete('/entries/:id/receipt', async (c) => {
  const id = c.req.param('id')
  await loadEditableEntry(c, id, true)
  await removeReceipt(c.env.DB, id)
  return c.body(null, 204)
})

app.notFound((c) => c.json(errorBody('not_found', 'Rota não encontrada'), 404))

app.onError((error, c) => {
  if (error instanceof HttpError) {
    if (error.retryAfter !== undefined) c.header('Retry-After', String(error.retryAfter))
    return c.json(errorBody(error.code, error.message), error.status)
  }
  if (error instanceof HTTPException) {
    return c.json(errorBody('invalid_request', error.status === 400 ? 'JSON inválido' : error.message), error.status)
  }
  if (error instanceof SyntaxError) {
    return c.json(errorBody('invalid_request', 'JSON inválido'), 400)
  }
  console.error(error)
  return c.json(errorBody('internal_error', 'Erro interno'), 500)
})

export default app
