import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import { LIMITS } from '../shared/contract'
import { SCENARIOS } from '../shared/scenarios'
import { authRoutes, meRoutes } from './accounts'
import { adminKey } from './auth'
import { avatarRoutes } from './avatars'
import { backoffice } from './backoffice'
import { listAttempts, releaseAttempts } from './attempts'
import { dataRoutes } from './data'
import { countTotals } from './db'
import type { Env } from './env'
import { HttpError, errorBody } from './errors'
import { loadShoppingState } from './shopping'
import { shoppingRoutes } from './shoppingApi'
import { groupAccess, groupsRoutes, invitesRoutes, manageRoutes } from './groupApi'
import { SEED_GROUP_ID, ensureGroup, findGroup, listAllGroups } from './groups'
import { clearAll, clearSeed, seedScenario } from './seed'
import { csrf, loadAuth, requireAuth } from './session'
import type { AppEnv } from './session'
import { buildState } from './state'
import { telemetry } from './telemetry'
import { countUsers } from './users'

const app = new Hono<AppEnv>().basePath('/api')

app.use('*', async (c, next) => {
  await next()
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
})

app.use('*', telemetry)

const seedEnabled = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  if (c.env.SEED_ENABLED !== 'true') throw new HttpError(404, 'not_found', 'Rota não encontrada')
  await next()
})

const admin = new Hono<{ Bindings: Env }>()

admin.use('*', adminKey)

admin.get('/stats', async (c) => {
  const now = Math.floor(Date.now() / 1000)
  const [totals, users, attempts] = await Promise.all([countTotals(c.env.DB), countUsers(c.env.DB), listAttempts(c.env.DB, now)])
  return c.json({ ...totals, users, trackedClients: attempts.length, lockedClients: attempts.filter((a) => a.lockedFor > 0).length })
})

admin.get('/groups', async (c) => c.json({ groups: await listAllGroups(c.env.DB) }))

admin.get('/export', async (c) => {
  const groups = await listAllGroups(c.env.DB)
  const states = await Promise.all(
    groups.map(async (group) => ({
      ...(await buildState(c.env.DB, group.name, undefined, group.id)),
      shopping: await loadShoppingState(c.env.DB, group.id, undefined, false),
    })),
  )
  c.header('Content-Disposition', `attachment; filename="racha-${new Date().toISOString().slice(0, 10)}.json"`)
  return c.json({ exportedAt: new Date().toISOString(), groups: states })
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

async function seedGroupOf(c: Context<{ Bindings: Env }>): Promise<string> {
  const id = c.req.query('group') ?? SEED_GROUP_ID
  if (id === SEED_GROUP_ID) await ensureGroup(c.env.DB, SEED_GROUP_ID, 'Seed (teste)', new Date().toISOString())
  const group = await findGroup(c.env.DB, id)
  if (!group) throw new HttpError(404, 'not_found', 'Grupo não encontrado')
  return group.id
}

admin.put('/seed/:id', async (c) => {
  const scenario = SCENARIOS.find((item) => item.id === c.req.param('id'))
  if (!scenario) throw new HttpError(404, 'not_found', 'Cenário não encontrado')
  const groupId = await seedGroupOf(c)
  const group = await findGroup(c.env.DB, groupId)
  return c.json(await seedScenario(c.env.DB, groupId, group?.name ?? '', scenario))
})

admin.delete('/seed/all', async (c) => c.json({ removed: await clearAll(c.env.DB, await seedGroupOf(c)) }))

admin.delete('/seed', async (c) => c.json({ removed: await clearSeed(c.env.DB, await seedGroupOf(c)) }))

app.route('/admin', admin)

app.use('*', csrf)

const tooLarge = (c: Context) => c.json(errorBody('payload_too_large', 'Requisição grande demais'), 413)
const smallBody = bodyLimit({ maxSize: LIMITS.bodyMaxBytes, onError: tooLarge })
const entryBody = bodyLimit({ maxSize: LIMITS.entryBodyMaxBytes, onError: tooLarge })
const avatarBody = bodyLimit({ maxSize: LIMITS.avatarBodyMaxBytes, onError: tooLarge })
const receiptBody = bodyLimit({ maxSize: LIMITS.receiptBodyMaxBytes, onError: tooLarge })

app.use('*', (c, next) => {
  if (/^\/api\/groups\/[^/]+\/entries\/[^/]+\/receipt$/.test(c.req.path)) return receiptBody(c, next)
  if (/^\/api\/groups\/[^/]+\/entries(?:\/[^/]+)?$/.test(c.req.path)) return entryBody(c, next)
  if (c.req.method === 'PUT' && /\/avatar$/.test(c.req.path)) return avatarBody(c, next)
  return smallBody(c, next)
})

app.use('*', loadAuth)

app.route('/auth', authRoutes)

app.use('*', requireAuth)

app.route('/me', meRoutes)

app.route('/avatars', avatarRoutes)

app.route('/backoffice', backoffice)

const scoped = new Hono<AppEnv>()

scoped.use('*', groupAccess)

scoped.route('/', manageRoutes)

scoped.route('/', dataRoutes)

scoped.route('/shopping', shoppingRoutes)

app.route('/groups/:gid', scoped)

app.route('/groups', groupsRoutes)

app.route('/invites', invitesRoutes)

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
