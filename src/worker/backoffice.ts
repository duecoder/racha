import type { D1Database } from '@cloudflare/workers-types'
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { LIMITS } from '../shared/contract'
import type { AdminGroup, AdminShoppingEvent, AdminShoppingGroup, AdminShoppingItem, AdminShoppingList, AdminUser, OverviewResponse } from '../shared/contract'
import { RANGES, RANGE_IDS, alignedStart, bucketCf, bucketRows, detectAnomalies } from '../shared/ops'
import type { RangeId } from '../shared/ops'
import { linkAvatars } from './avatars'
import { listAttempts, releaseAttempts } from './attempts'
import { cloudflareConfigured, fetchD1Series, fetchD1Size, fetchWorkerSeries } from './cloudflare'
import { countMembers, isUniqueViolation } from './db'
import { HttpError } from './errors'
import { claimMember, countUserGroups, createJoinedMember, deleteGroup, findGroup, findMembership, restoreGroup, setArchived, uniqueMemberName } from './groups'
import { parseAdminEmails } from './permissions'
import { deleteEvent, deleteList, moveList, restoreEvent, setArchived as setShoppingArchived, unarchiveEvent } from './shopping'
import { adminJoinSchema, shoppingMoveSchema } from './schemas'
import { authOf } from './session'
import type { AppEnv } from './session'
import { firstRecorded, loadOwnRows, loadRouteStats, loadStatusSplit } from './telemetry'
import { deleteAccount } from './users'
import { cleanName, json } from './validate'

export const backoffice = new Hono<AppEnv>()

backoffice.use(
  '*',
  createMiddleware<AppEnv>(async (c, next) => {
    if (!authOf(c).isAdmin) throw new HttpError(404, 'not_found', 'Rota não encontrada')
    await next()
  }),
)

async function count(db: D1Database, sql: string, ...binds: unknown[]): Promise<number> {
  const row = await db.prepare(sql).bind(...binds).first<{ n: number }>()
  return row?.n ?? 0
}

backoffice.get('/overview', async (c) => {
  const db = c.env.DB
  const id = (c.req.query('range') ?? '24h') as RangeId
  if (!RANGE_IDS.includes(id)) throw new HttpError(400, 'invalid_request', 'Período inválido')
  const range = RANGES[id]
  const now = Math.floor(Date.now() / 1000)
  const start = alignedStart(now, range.seconds, range.step)
  const end = (Math.floor(now / range.step) + 1) * range.step

  const configured = cloudflareConfigured(c.env)
  const [rows, routes, statuses, since, cf, totals] = await Promise.all([
    loadOwnRows(db, start, end),
    loadRouteStats(db, start, end),
    loadStatusSplit(db, start, end),
    firstRecorded(db),
    configured
      ? Promise.all([fetchWorkerSeries(c.env, start, now), fetchD1Series(c.env, start, now), fetchD1Size(c.env)]).then(
          ([worker, d1, size]) => ({ ok: true as const, worker, d1, size }),
          (error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : 'Falha ao consultar a Cloudflare' }),
        )
      : Promise.resolve(null),
    Promise.all([
      count(db, 'SELECT COUNT(*) AS n FROM users'),
      count(db, 'SELECT COUNT(*) AS n FROM groups WHERE deleted_at IS NULL'),
      count(db, 'SELECT COUNT(*) AS n FROM members'),
      count(db, 'SELECT COUNT(*) AS n FROM entries WHERE deleted_at IS NULL'),
      count(db, 'SELECT COUNT(*) AS n FROM shopping_events e JOIN groups g ON g.id = e.group_id WHERE e.deleted_at IS NULL AND g.deleted_at IS NULL'),
      count(db, 'SELECT COUNT(*) AS n FROM shopping_lists l JOIN groups g ON g.id = l.group_id WHERE l.deleted_at IS NULL AND g.deleted_at IS NULL'),
      count(db, `SELECT COUNT(*) AS n FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE i.deleted_at IS NULL AND l.deleted_at IS NULL`),
      count(db, `SELECT COUNT(*) AS n FROM shopping_purchases p JOIN shopping_items i ON i.id = p.item_id JOIN shopping_lists l ON l.id = i.list_id WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND l.deleted_at IS NULL`),
      count(db, `SELECT COALESCE(SUM(p.total_cents), 0) AS n FROM shopping_purchases p JOIN shopping_items i ON i.id = p.item_id JOIN shopping_lists l ON l.id = i.list_id WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND l.deleted_at IS NULL`),
      count(db, `SELECT COALESCE(SUM(p.total_cents), 0) AS n FROM shopping_purchases p JOIN shopping_items i ON i.id = p.item_id JOIN shopping_lists l ON l.id = i.list_id WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND l.deleted_at IS NULL AND EXISTS (SELECT 1 FROM entries e WHERE e.id = p.entry_id AND e.deleted_at IS NULL)`),
      count(db, 'SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE expires_at > ?', now),
      count(db, 'SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE created_at > ?', now - 86400),
      listAttempts(db, now),
    ]),
  ])

  const points = bucketRows(rows, start, end, range.step)
  const cfPoints = cf?.ok ? bucketCf(cf.worker, start, end, range.step) : []
  const cfErrors = cfPoints.reduce((sum, point) => sum + point.errors, 0)
  const body: OverviewResponse = {
    range: id,
    step: range.step,
    start,
    end,
    totals: {
      users: totals[0],
      groups: totals[1],
      people: totals[2],
      entries: totals[3],
      events: totals[4],
      lists: totals[5],
      items: totals[6],
      purchases: totals[7],
      spentCents: totals[8],
      billedCents: totals[9],
      activeSessions: totals[10],
      logins24h: totals[11],
      lockedClients: totals[12].filter((item) => item.lockedFor > 0).length,
    },
    own: { points, statuses, routes, since },
    cloudflare: {
      configured,
      ...(cf && !cf.ok ? { error: cf.message } : {}),
      points: cfPoints,
      ...(cf?.ok ? { d1: { points: cf.d1, sizeBytes: cf.size } } : {}),
    },
    anomalies: detectAnomalies(points, cfErrors),
  }
  return c.json(body)
})

type UserRow = { id: string; email: string; name: string; avatar: string | null; created_at: string; google: number; last: number | null; sessions: number; entries: number }

function like(text: string): string {
  return `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}

backoffice.get('/users', async (c) => {
  const db = c.env.DB
  const q = (c.req.query('q') ?? '').trim().slice(0, 60)
  const now = Math.floor(Date.now() / 1000)
  const pattern = like(q)
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.avatar, u.created_at, (u.google_sub IS NOT NULL) AS google,
        (SELECT MAX(created_at) FROM sessions WHERE user_id = u.id) AS last,
        (SELECT COUNT(*) FROM sessions WHERE user_id = u.id AND expires_at > ?1) AS sessions,
        (SELECT COUNT(*) FROM entries WHERE created_by_user = u.id AND deleted_at IS NULL) AS entries
       FROM users u
       WHERE ?2 = '' OR u.email LIKE ?3 ESCAPE '\\' OR u.name LIKE ?3 ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM members m WHERE m.user_id = u.id AND m.name LIKE ?3 ESCAPE '\\')
       ORDER BY COALESCE(last, 0) DESC, u.created_at DESC LIMIT 60`,
    )
    .bind(now, q, pattern)
    .all<UserRow>()
  const ids = results.map((row) => row.id)
  const memberships = new Map<string, AdminUser['groups']>()
  if (ids.length > 0) {
    const { results: rows } = await db
      .prepare(
        `SELECT m.user_id, g.id, g.name, m.role FROM members m JOIN groups g ON g.id = m.group_id
         WHERE g.deleted_at IS NULL AND m.user_id IN (${ids.map(() => '?').join(',')}) ORDER BY g.created_at, g.id`,
      )
      .bind(...ids)
      .all<{ user_id: string; id: string; name: string; role: 'owner' | 'member' }>()
    for (const row of rows) memberships.set(row.user_id, [...(memberships.get(row.user_id) ?? []), { id: row.id, name: row.name, role: row.role }])
  }
  const admins = parseAdminEmails(c.env.ADMIN_EMAILS)
  const users = await linkAvatars('users', results.map((row): AdminUser => ({
    id: row.id,
    email: row.email,
    name: row.name,
    ...(row.avatar ? { avatar: row.avatar } : {}),
    createdAt: row.created_at,
    google: row.google === 1,
    admin: admins.has(row.email.toLowerCase()),
    lastLoginAt: row.last,
    sessions: row.sessions,
    entries: row.entries,
    groups: memberships.get(row.id) ?? [],
  })))
  return c.json({ users, total: await count(db, 'SELECT COUNT(*) AS n FROM users') })
})

backoffice.post('/users/:id/signout', async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(c.req.param('id')).run()
  return c.json({ revoked: result.meta.changes })
})

backoffice.post('/users/:id/groups', json(adminJoinSchema), async (c) => {
  const db = c.env.DB
  const userId = c.req.param('id')
  const user = await db.prepare('SELECT name, email FROM users WHERE id = ?').bind(userId).first<{ name: string; email: string }>()
  if (!user) throw new HttpError(404, 'not_found', 'Conta não encontrada')
  const input = c.req.valid('json')
  const group = await findGroup(db, input.groupId)
  if (!group) throw new HttpError(404, 'not_found', 'Grupo não encontrado')
  if (group.archived_at !== null) throw new HttpError(409, 'group_archived', 'Este grupo está arquivado e não aceita novas pessoas')
  if (await findMembership(db, group.id, userId)) throw new HttpError(409, 'already_member', 'Esta conta já faz parte do grupo')
  if ((await countUserGroups(db, userId)) >= LIMITS.maxGroupsPerUser) {
    throw new HttpError(422, 'too_many_groups', `Cada conta pode estar em até ${LIMITS.maxGroupsPerUser} grupos`)
  }
  if (input.memberId) {
    const result = await claimMember(db, group.id, userId, input.memberId)
    if (result === 'missing') throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
    if (result === 'taken') throw new HttpError(409, 'member_taken', 'Essa pessoa já pertence a outra conta')
    if (result === 'has_member') throw new HttpError(409, 'already_member', 'Esta conta já faz parte do grupo')
    const claimed = await db.prepare('SELECT name FROM members WHERE id = ?').bind(input.memberId).first<{ name: string }>()
    return c.json({ groupId: group.id, memberId: input.memberId, name: claimed?.name ?? '' })
  }
  if ((await countMembers(db, group.id)) >= LIMITS.maxMembers) throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  const base = cleanName((user.name.trim() || user.email.split('@')[0] || 'Pessoa').slice(0, LIMITS.nameMax))
  const name = await uniqueMemberName(db, group.id, base)
  let memberId: string | 'has_member' | 'full'
  try {
    memberId = await createJoinedMember(db, group.id, userId, name, new Date().toISOString())
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome. Tente de novo.')
    throw error
  }
  if (memberId === 'has_member') throw new HttpError(409, 'already_member', 'Esta conta já faz parte do grupo')
  if (memberId === 'full') throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  return c.json({ groupId: group.id, memberId, name }, 201)
})

backoffice.delete('/users/:id', async (c) => {
  const id = c.req.param('id')
  if (id === authOf(c).userId) throw new HttpError(409, 'cannot_delete_self', 'Use "Excluir minha conta" no seu perfil')
  const user = await c.env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(id).first<{ email: string }>()
  if (!user) throw new HttpError(404, 'not_found', 'Conta não encontrada')
  await deleteAccount(c.env.DB, id, user.email)
  return c.body(null, 204)
})

backoffice.get('/groups', async (c) => {
  const db = c.env.DB
  const [groups, members] = await Promise.all([
    db
      .prepare(
        `SELECT g.id, g.name, g.avatar, g.created_at, g.archived_at, g.deleted_at, (SELECT COUNT(*) FROM entries WHERE group_id = g.id AND deleted_at IS NULL) AS entries,
          (SELECT COUNT(*) FROM shopping_events WHERE group_id = g.id AND deleted_at IS NULL) AS events,
          (SELECT COUNT(*) FROM shopping_lists WHERE group_id = g.id AND deleted_at IS NULL) AS lists
         FROM groups g ORDER BY g.created_at, g.id`,
      )
      .all<{ id: string; name: string; avatar: string | null; created_at: string; archived_at: string | null; deleted_at: string | null; entries: number; events: number; lists: number }>(),
    db
      .prepare(
        `SELECT m.id, m.group_id, m.name, m.role, u.email, COALESCE(u.avatar, m.avatar) AS avatar,
          (SELECT COUNT(*) FROM entries e WHERE e.group_id = m.group_id AND e.deleted_at IS NULL AND (e.paid_by = m.id OR e.from_id = m.id)) AS entries
         FROM members m LEFT JOIN users u ON u.id = m.user_id ORDER BY m.created_at, m.id`,
      )
      .all<{ id: string; group_id: string; name: string; role: 'owner' | 'member'; email: string | null; avatar: string | null; entries: number }>(),
  ])
  const people = await linkAvatars('members', members.results.map(({ avatar, ...member }) => ({ ...member, ...(avatar ? { avatar } : {}) })))
  const photographed = await linkAvatars('groups', groups.results.map(({ avatar, ...group }) => ({ ...group, ...(avatar ? { avatar } : {}) })))
  const out: AdminGroup[] = photographed.map((group) => ({
    id: group.id,
    name: group.name,
    ...(group.avatar ? { avatar: group.avatar } : {}),
    archived: group.archived_at !== null,
    deleted: group.deleted_at !== null,
    createdAt: group.created_at,
    entries: group.entries,
    events: group.events,
    lists: group.lists,
    members: people
      .filter((member) => member.group_id === group.id)
      .map((member) => ({ id: member.id, name: member.name, role: member.role, claimed: member.email !== null, entries: member.entries, ...(member.email ? { email: member.email } : {}), ...(member.avatar ? { avatar: member.avatar } : {}) })),
  }))
  return c.json({ groups: out })
})

backoffice.delete('/groups/:id', async (c) => {
  if (!(await deleteGroup(c.env.DB, c.req.param('id'), new Date().toISOString()))) throw new HttpError(404, 'not_found', 'Grupo não encontrado')
  return c.body(null, 204)
})

backoffice.post('/groups/:id/archive', async (c) => {
  const group = await findGroup(c.env.DB, c.req.param('id'))
  if (!group) throw new HttpError(404, 'not_found', 'Grupo não encontrado')
  if (group.archived_at === null) await setArchived(c.env.DB, group.id, new Date().toISOString())
  return c.body(null, 204)
})

backoffice.post('/groups/:id/unarchive', async (c) => {
  const group = await findGroup(c.env.DB, c.req.param('id'))
  if (!group) throw new HttpError(404, 'not_found', 'Grupo não encontrado')
  await setArchived(c.env.DB, group.id, null)
  return c.body(null, 204)
})

backoffice.post('/groups/:id/restore', async (c) => {
  if (!(await restoreGroup(c.env.DB, c.req.param('id')))) throw new HttpError(404, 'not_found', 'Grupo excluído não encontrado')
  return c.body(null, 204)
})

type ShoppingListRow = {
  id: string
  group_id: string
  event_id: string | null
  name: string
  description: string | null
  due_date: string | null
  created_at: string
  archived_at: string | null
  deleted_at: string | null
  items: number
  bought: number
  purchases: number
  spent: number
  billed: number
}

const PURCHASE_LIVE = `p.deleted_at IS NULL AND i.deleted_at IS NULL`

backoffice.get('/shopping', async (c) => {
  const db = c.env.DB
  const [groups, events, lists] = await Promise.all([
    db.prepare('SELECT id, name, archived_at FROM groups WHERE deleted_at IS NULL ORDER BY created_at, id').all<{ id: string; name: string; archived_at: string | null }>(),
    db.prepare('SELECT id, group_id, name, location, start_date, end_date, budget_cents, created_at, archived_at, deleted_at FROM shopping_events ORDER BY created_at, rowid').all<{ id: string; group_id: string; name: string; location: string | null; start_date: string | null; end_date: string | null; budget_cents: number | null; created_at: string; archived_at: string | null; deleted_at: string | null }>(),
    db
      .prepare(
        `SELECT l.id, l.group_id, l.event_id, l.name, l.description, l.due_date, l.created_at, l.archived_at, l.deleted_at,
          (SELECT COUNT(*) FROM shopping_items i WHERE i.list_id = l.id AND i.deleted_at IS NULL) AS items,
          (SELECT COUNT(DISTINCT i.id) FROM shopping_items i JOIN shopping_purchases p ON p.item_id = i.id WHERE i.list_id = l.id AND ${PURCHASE_LIVE}) AS bought,
          (SELECT COUNT(*) FROM shopping_items i JOIN shopping_purchases p ON p.item_id = i.id WHERE i.list_id = l.id AND ${PURCHASE_LIVE}) AS purchases,
          (SELECT COALESCE(SUM(p.total_cents), 0) FROM shopping_items i JOIN shopping_purchases p ON p.item_id = i.id WHERE i.list_id = l.id AND ${PURCHASE_LIVE}) AS spent,
          (SELECT COALESCE(SUM(p.total_cents), 0) FROM shopping_items i JOIN shopping_purchases p ON p.item_id = i.id WHERE i.list_id = l.id AND ${PURCHASE_LIVE}
            AND EXISTS (SELECT 1 FROM entries e WHERE e.id = p.entry_id AND e.deleted_at IS NULL)) AS billed
         FROM shopping_lists l ORDER BY l.created_at, l.rowid`,
      )
      .all<ShoppingListRow>(),
  ])
  const listOf = (row: ShoppingListRow): AdminShoppingList => ({
    id: row.id,
    name: row.name,
    eventId: row.event_id,
    description: row.description,
    dueDate: row.due_date,
    createdAt: row.created_at,
    archived: row.archived_at !== null,
    deleted: row.deleted_at !== null,
    items: row.items,
    bought: row.bought,
    purchases: row.purchases,
    spentCents: row.spent,
    billedCents: row.billed,
  })
  const out: AdminShoppingGroup[] = []
  for (const group of groups.results) {
    const groupEvents: AdminShoppingEvent[] = events.results
      .filter((event) => event.group_id === group.id)
      .map((event) => ({
        id: event.id,
        name: event.name,
        location: event.location,
        startDate: event.start_date,
        endDate: event.end_date,
        budgetCents: event.budget_cents,
        createdAt: event.created_at,
        archived: event.archived_at !== null,
        deleted: event.deleted_at !== null,
        lists: lists.results.filter((row) => row.event_id === event.id).map(listOf),
      }))
    const loose = lists.results.filter((row) => row.group_id === group.id && row.event_id === null).map(listOf)
    if (groupEvents.length > 0 || loose.length > 0) out.push({ id: group.id, name: group.name, archived: group.archived_at !== null, events: groupEvents, loose })
  }
  return c.json({ groups: out })
})

async function shoppingRow(db: D1Database, table: 'shopping_events' | 'shopping_lists', id: string): Promise<{ group_id: string } | null> {
  return db.prepare(`SELECT group_id FROM ${table} WHERE id = ?`).bind(id).first<{ group_id: string }>()
}

backoffice.get('/shopping/lists/:id/items', async (c) => {
  const id = c.req.param('id')
  if (!(await shoppingRow(c.env.DB, 'shopping_lists', id))) throw new HttpError(404, 'not_found', 'Lista não encontrada')
  const { results } = await c.env.DB
    .prepare(
      `SELECT i.id, i.name, i.unit, i.quantity_milli, i.optional,
        (SELECT COUNT(*) FROM shopping_purchases p WHERE p.item_id = i.id AND p.deleted_at IS NULL) AS purchases,
        (SELECT COALESCE(SUM(p.total_cents), 0) FROM shopping_purchases p WHERE p.item_id = i.id AND p.deleted_at IS NULL) AS spent,
        (SELECT group_concat(m.name, char(31)) FROM shopping_item_assignees a JOIN members m ON m.id = a.member_id WHERE a.item_id = i.id) AS assignees
       FROM shopping_items i WHERE i.list_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.rowid`,
    )
    .bind(id)
    .all<{ id: string; name: string; unit: string; quantity_milli: number | null; optional: number; purchases: number; spent: number; assignees: string | null }>()
  const items: AdminShoppingItem[] = results.map((row) => ({
    id: row.id,
    name: row.name,
    unit: row.unit,
    quantityMilli: row.quantity_milli,
    optional: row.optional === 1,
    assignees: row.assignees ? row.assignees.split('\u001f') : [],
    purchases: row.purchases,
    spentCents: row.spent,
  }))
  return c.json({ items })
})

backoffice.post('/shopping/events/:id/archive', async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_events', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Evento não encontrado')
  await setShoppingArchived(c.env.DB, 'shopping_events', row.group_id, c.req.param('id'), new Date().toISOString())
  return c.body(null, 204)
})

backoffice.post('/shopping/events/:id/unarchive', async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_events', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Evento não encontrado')
  if ((await unarchiveEvent(c.env.DB, row.group_id, c.req.param('id'))) === 'template_in_use') {
    throw new HttpError(409, 'template_in_use', 'Já existe um evento ativo criado a partir deste modelo')
  }
  return c.body(null, 204)
})

backoffice.post('/shopping/lists/:id/archive', async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_lists', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Lista não encontrada')
  await setShoppingArchived(c.env.DB, 'shopping_lists', row.group_id, c.req.param('id'), new Date().toISOString())
  return c.body(null, 204)
})

backoffice.post('/shopping/lists/:id/unarchive', async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_lists', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Lista não encontrada')
  await setShoppingArchived(c.env.DB, 'shopping_lists', row.group_id, c.req.param('id'), null)
  return c.body(null, 204)
})

backoffice.put('/shopping/lists/:id/event', json(shoppingMoveSchema), async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_lists', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Lista não encontrada')
  const { eventId } = c.req.valid('json')
  if (eventId !== null && !(await c.env.DB.prepare('SELECT 1 AS ok FROM shopping_events WHERE id = ? AND group_id = ? AND deleted_at IS NULL').bind(eventId, row.group_id).first())) {
    throw new HttpError(404, 'not_found', 'Evento não encontrado neste grupo')
  }
  await moveList(c.env.DB, row.group_id, c.req.param('id'), eventId)
  return c.body(null, 204)
})

backoffice.delete('/shopping/events/:id', async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_events', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Evento não encontrado')
  await deleteEvent(c.env.DB, row.group_id, c.req.param('id'), new Date().toISOString())
  return c.body(null, 204)
})

backoffice.post('/shopping/events/:id/restore', async (c) => {
  const restored = await restoreEvent(c.env.DB, c.req.param('id'))
  if (restored === 'template_in_use') throw new HttpError(409, 'template_in_use', 'Já existe um evento ativo criado a partir deste modelo')
  if (restored === 'missing') throw new HttpError(404, 'not_found', 'Evento excluído não encontrado')
  return c.body(null, 204)
})

backoffice.delete('/shopping/lists/:id', async (c) => {
  const row = await shoppingRow(c.env.DB, 'shopping_lists', c.req.param('id'))
  if (!row) throw new HttpError(404, 'not_found', 'Lista não encontrada')
  await deleteList(c.env.DB, row.group_id, c.req.param('id'), new Date().toISOString())
  return c.body(null, 204)
})

backoffice.post('/shopping/lists/:id/restore', async (c) => {
  const result = await c.env.DB.prepare('UPDATE shopping_lists SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL').bind(c.req.param('id')).run()
  if (result.meta.changes === 0) throw new HttpError(404, 'not_found', 'Lista excluída não encontrada')
  return c.body(null, 204)
})

backoffice.get('/locks', async (c) => c.json({ clients: await listAttempts(c.env.DB, Math.floor(Date.now() / 1000)) }))

backoffice.delete('/locks', async (c) => c.json({ released: await releaseAttempts(c.env.DB, null) }))
