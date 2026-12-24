import { SHOPPING_TEMPLATES } from '../../src/shared/shoppingTemplates'
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminGroup, AdminShoppingGroup, AdminShoppingItem, AdminUser, OverviewResponse } from '../../src/shared/contract'
import { recordRequest } from '../../src/worker/telemetry'
import { addGroup, addMember, ADMIN_EMAIL, api, avatarOf, loginAs, memberFor, post, resetDb } from './helpers'

beforeEach(resetDb)
afterEach(() => vi.restoreAllMocks())

const overview = async (cookie?: string, range = '24h') => api(`/backoffice/overview?range=${range}`, {}, cookie)

describe('back-office access', () => {
  it('hides every route from non-admins and anonymous users', async () => {
    const plain = await loginAs('comum@example.com', 'Comum')
    expect((await overview(plain.cookie)).status).toBe(404)
    expect((await api('/backoffice/users', {}, plain.cookie)).status).toBe(404)
    expect((await api('/backoffice/groups', {}, plain.cookie)).status).toBe(404)
    expect((await api('/backoffice/locks', {}, plain.cookie)).status).toBe(404)
    expect((await api(`/backoffice/users/${plain.userId}/signout`, { method: 'POST' }, plain.cookie)).status).toBe(404)
    expect((await api(`/backoffice/users/${plain.userId}`, { method: 'DELETE' }, plain.cookie)).status).toBe(404)
    expect((await overview(undefined, '24h')).status).toBe(200)
    expect((await api('/backoffice/overview', {}, null)).status).toBe(401)
  })

  it('exposes the admin flag to the client only for admins', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const me = (await (await api('/auth/me', {}, admin.cookie)).json()) as { user: { isAdmin: boolean } }
    expect(me.user.isAdmin).toBe(true)
  })
})

describe('overview', () => {
  it('records requests and reports series, routes, statuses and totals', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    await api('/groups', {}, admin.cookie)
    await api('/groups/nao-existe/state', {}, admin.cookie)
    await vi.waitFor(async () => {
      const body = (await (await overview(admin.cookie, '1h')).json()) as OverviewResponse
      expect(body.own.points.reduce((sum, point) => sum + point.requests, 0)).toBeGreaterThanOrEqual(2)
    })
    const body = (await (await overview(admin.cookie, '1h')).json()) as OverviewResponse
    expect(body.step).toBe(300)
    expect(body.own.routes.map((row) => row.route)).toContain('/api/groups/:gid/state')
    expect(body.own.statuses.clientError).toBeGreaterThanOrEqual(1)
    expect(body.own.since).not.toBeNull()
    expect(body.totals.users).toBeGreaterThanOrEqual(2)
    expect(body.totals.activeSessions).toBeGreaterThanOrEqual(1)
    expect(body.cloudflare.configured).toBe(false)
    expect(body.cloudflare.points).toEqual([])
  })

  it('flags anomalies from recorded errors and ignores back-office calls in the stats', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const now = Math.floor(Date.now() / 1000)
    await recordRequest(env.DB, now, '/api/groups/:gid/entries', 500, 12)
    await recordRequest(env.DB, now, '/api/auth/me', 429, 3)
    const body = (await (await overview(admin.cookie, '24h')).json()) as OverviewResponse
    expect(body.anomalies.map((item) => item.id)).toEqual(expect.arrayContaining(['server-errors', 'rate-limited']))
    expect(body.own.routes.some((row) => row.route.startsWith('/api/backoffice'))).toBe(false)
  })

  it('rejects an invalid range', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    expect((await overview(admin.cookie, '2y')).status).toBe(400)
  })

  it('merges Cloudflare analytics when configured and reports failures', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const hour = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString()
    const real = globalThis.fetch
    const calls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (!url.startsWith('https://api.cloudflare.com')) return real(input, init)
      calls.push(url)
      if (url.endsWith('/graphql')) {
        const query = JSON.parse(String(init?.body)).query as string
        const data = query.includes('workersInvocationsAdaptive')
          ? { workersInvocationsAdaptive: [{ dimensions: { datetimeHour: hour }, sum: { requests: 7, errors: 1 }, quantiles: { cpuTimeP50: 2000, cpuTimeP99: 9000, wallTimeP50: 300000, wallTimeP99: 600000 } }] }
          : { d1AnalyticsAdaptiveGroups: [{ dimensions: { datetimeHour: hour }, sum: { readQueries: 5, writeQueries: 2, rowsRead: 100, rowsWritten: 3 }, quantiles: { queryBatchTimeMsP50: 0.2, queryBatchTimeMsP99: 2 } }] }
        return Response.json({ data: { viewer: { accounts: [data] } } })
      }
      return Response.json({ result: { file_size: 4096 } })
    })
    Object.assign(env, { CF_API_TOKEN: 'token-de-teste', CF_ACCOUNT_ID: 'conta', WORKER_NAME: 'racha', D1_DATABASE_ID: 'banco' })
    try {
      const body = (await (await overview(admin.cookie, '7d')).json()) as OverviewResponse
      expect(body.cloudflare.configured).toBe(true)
      expect(body.cloudflare.points.reduce((sum, point) => sum + point.requests, 0)).toBe(7)
      expect(body.cloudflare.points.find((point) => point.requests > 0)?.cpuP50).toBe(2)
      expect(body.cloudflare.d1?.sizeBytes).toBe(4096)
      expect(body.cloudflare.d1?.points[0]).toMatchObject({ reads: 5, writes: 2, rowsRead: 100 })
      expect(body.anomalies.map((item) => item.id)).toContain('cf-errors')
      expect(calls.length).toBe(3)

      for (const [range, dimension] of [['24h', 'datetimeFiveMinutes'], ['7d', 'datetimeHour']]) {
        const asked = vi.mocked(globalThis.fetch).mock.calls.length
        await overview(admin.cookie, range!)
        const queries = vi.mocked(globalThis.fetch).mock.calls.slice(asked).map(([, init]) => String(init?.body))
        expect(queries.find((query) => query.includes('workersInvocationsAdaptive'))).toContain(`dimensions{${dimension}}`)
      }

      vi.mocked(globalThis.fetch).mockImplementation(async () => new Response('{}', { status: 403 }))
      const failed = (await (await overview(admin.cookie, '1h')).json()) as OverviewResponse
      expect(failed.cloudflare.error).toContain('permissão')
      expect(failed.cloudflare.points).toEqual([])

      vi.mocked(globalThis.fetch).mockImplementation(async () => Response.json({ errors: [{ message: 'boom' }] }))
      expect(((await (await overview(admin.cookie, '1h')).json()) as OverviewResponse).cloudflare.error).toBe('boom')
    } finally {
      Object.assign(env, { CF_API_TOKEN: undefined, CF_ACCOUNT_ID: undefined, WORKER_NAME: undefined, D1_DATABASE_ID: undefined })
    }
  })
})

describe('accounts and groups', () => {
  it('searches accounts by e-mail, name and member name', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const ana = await memberFor('ana.silva@example.com', 'Ana Silva')
    await loginAs('bruno@example.com', 'Bruno')
    const all = (await (await api('/backoffice/users', {}, admin.cookie)).json()) as { users: AdminUser[]; total: number }
    expect(all.total).toBeGreaterThanOrEqual(3)
    const byMail = (await (await api('/backoffice/users?q=ana.silva', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(byMail.users.map((user) => user.id)).toEqual([ana.userId])
    expect(byMail.users[0]).toMatchObject({ email: 'ana.silva@example.com', google: false, admin: false, sessions: 1, groups: [{ id: 'g1', role: 'member' }] })
    const byName = (await (await api('/backoffice/users?q=bruno', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(byName.users).toHaveLength(1)
    expect(byName.users[0]!.groups).toEqual([])
    const wild = (await (await api('/backoffice/users?q=%25', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(wild.users).toEqual([])
  })

  it('signs a user out everywhere and deletes accounts, but not the admin own', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const ana = await memberFor('ana@example.com', 'Ana')
    expect((await api('/groups', {}, ana.cookie)).status).toBe(200)
    const out = await api(`/backoffice/users/${ana.userId}/signout`, { method: 'POST' }, admin.cookie)
    expect(((await out.json()) as { revoked: number }).revoked).toBe(1)
    expect((await api('/groups', {}, ana.cookie)).status).toBe(401)
    expect((await api(`/backoffice/users/${admin.userId}`, { method: 'DELETE' }, admin.cookie)).status).toBe(409)
    expect((await api('/backoffice/users/nao-existe', { method: 'DELETE' }, admin.cookie)).status).toBe(404)
    expect((await api(`/backoffice/users/${ana.userId}`, { method: 'DELETE' }, admin.cookie)).status).toBe(204)
    const left = (await (await api('/backoffice/users?q=ana@', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(left.users).toEqual([])
  })

  it('lists groups with claimed and unclaimed people', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    await memberFor('ana@example.com', 'Ana', 'g1', 'owner')
    await post('/members', { name: 'Sem Conta' }, admin.cookie)
    const body = (await (await api('/backoffice/groups', {}, admin.cookie)).json()) as { groups: AdminGroup[] }
    const group = body.groups.find((item) => item.id === 'g1')!
    expect(group.members.find((member) => member.name === 'Ana')).toMatchObject({ claimed: true, role: 'owner', email: 'ana@example.com' })
    expect(group.members.find((member) => member.name === 'Sem Conta')).toMatchObject({ claimed: false })
  })

  it('soft deletes a group, hides it everywhere and restores it, admin only', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const plain = await loginAs('plain@example.com', 'Plain')
    const ana = await memberFor('ana@example.com', 'Ana', 'g1', 'owner')
    await addGroup('g2')
    await memberFor('bia@example.com', 'Bia', 'g2', 'owner')
    await env.DB.prepare("INSERT INTO entries (id, kind, description, amount, paid_by, date, created_at, updated_at, group_id, split_mode) VALUES ('e1', 'expense', 'Pizza', 1000, ?, '2026-01-01', 'x', 'x', 'g1', 'equal')").bind(ana.id).run()
    await env.DB.prepare("INSERT INTO entry_shares (entry_id, member_id, amount) VALUES ('e1', ?, 1000)").bind(ana.id).run()
    expect((await api('/backoffice/groups/g1', { method: 'DELETE' }, plain.cookie)).status).toBe(404)
    expect((await api('/backoffice/groups/nao-existe', { method: 'DELETE' }, admin.cookie)).status).toBe(404)
    expect((await api('/backoffice/groups/g1', { method: 'DELETE' }, admin.cookie)).status).toBe(204)
    expect((await api('/backoffice/groups/g1', { method: 'DELETE' }, admin.cookie)).status).toBe(404)
    const count = async (table: string, where: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<{ n: number }>())!.n
    expect(await count('groups', "id = 'g1' AND deleted_at IS NOT NULL")).toBe(1)
    expect(await count('members', "group_id = 'g1'")).toBe(1)
    expect(await count('entries', "group_id = 'g1'")).toBe(1)
    expect(await count('entry_shares', "entry_id = 'e1'")).toBe(1)
    expect((await api('/state', {}, ana.cookie)).status).toBe(404)
    const mine = (await (await api('/groups', {}, ana.cookie)).json()) as { groups: { id: string }[] }
    expect(mine.groups.find((group) => group.id === 'g1')).toBeUndefined()
    const listed = (await (await api('/backoffice/groups', {}, admin.cookie)).json()) as { groups: AdminGroup[] }
    expect(listed.groups.find((group) => group.id === 'g1')).toMatchObject({ deleted: true, entries: 1 })
    expect((await post('/backoffice/groups/g1/restore', {}, plain.cookie)).status).toBe(404)
    expect((await post('/backoffice/groups/g2/restore', {}, admin.cookie)).status).toBe(404)
    expect((await post('/backoffice/groups/g1/restore', {}, admin.cookie)).status).toBe(204)
    expect((await api('/state', {}, ana.cookie)).status).toBe(200)
    expect(await count('groups', "id = 'g2' AND deleted_at IS NULL")).toBe(1)
  })

  it('lists and clears login locks', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    await env.DB.prepare('INSERT INTO auth_attempts (client, failures, window_start, locked_until) VALUES (?, 5, ?, ?)')
      .bind('abcdef0123456789', Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000) + 600)
      .run()
    const locks = (await (await api('/backoffice/locks', {}, admin.cookie)).json()) as { clients: { lockedFor: number }[] }
    expect(locks.clients[0]!.lockedFor).toBeGreaterThan(0)
    const ov = (await (await overview(admin.cookie)).json()) as OverviewResponse
    expect(ov.totals.lockedClients).toBe(1)
    expect(((await (await api('/backoffice/locks', { method: 'DELETE' }, admin.cookie)).json()) as { released: number }).released).toBe(1)
  })
})

describe('photos', () => {
  const PHOTO = 'data:image/jpeg;base64,/9j/4AAQ'
  const LEGACY = 'data:image/jpeg;base64,/9j/4AAR'

  it('returns the account photo in accounts and the person photo in groups', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const ana = await memberFor('ana@example.com', 'Ana')
    const semConta = await addMember('Borinho')
    await env.DB.prepare('UPDATE users SET avatar = ? WHERE id = ?').bind(PHOTO, ana.userId).run()
    await env.DB.prepare('UPDATE members SET avatar = ? WHERE id = ?').bind(LEGACY, semConta).run()
    const users = (await (await api('/backoffice/users?q=ana', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(await avatarOf(users.users[0]!.avatar)).toBe(PHOTO)
    const bruno = await loginAs('bruno@example.com', 'Bruno')
    const none = (await (await api('/backoffice/users?q=bruno', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(none.users[0]!.id).toBe(bruno.userId)
    expect(none.users[0]).not.toHaveProperty('avatar')
    const groups = (await (await api('/backoffice/groups', {}, admin.cookie)).json()) as { groups: AdminGroup[] }
    const members = groups.groups.find((group) => group.id === 'g1')!.members
    expect(await avatarOf(members.find((member) => member.id === ana.id)!.avatar)).toBe(PHOTO)
    expect(await avatarOf(members.find((member) => member.id === semConta)!.avatar)).toBe(LEGACY)
  })
})

describe('adding an account to a group', () => {
  const add = (userId: string, groupId: string, cookie: string) => post(`/backoffice/users/${userId}/groups`, { groupId }, cookie)

  it('hides the route from non-admins', async () => {
    const plain = await loginAs('comum@example.com', 'Comum')
    const other = await loginAs('outra@example.com', 'Outra')
    expect((await add(other.userId, 'g1', plain.cookie)).status).toBe(404)
  })

  it('links the account to the group as a member and lists the group on the account', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const daniel = await loginAs('daniel@example.com', 'Daniel Gianetti')
    const res = await add(daniel.userId, 'g1', admin.cookie)
    expect(res.status).toBe(201)
    const body = (await res.json()) as { groupId: string; memberId: string; name: string }
    expect(body).toMatchObject({ groupId: 'g1', name: 'Daniel Gianetti' })
    expect(await env.DB.prepare('SELECT role, user_id FROM members WHERE id = ?').bind(body.memberId).first()).toEqual({ role: 'member', user_id: daniel.userId })
    expect((await api('/state', {}, daniel.cookie)).status).toBe(200)
    const users = (await (await api('/backoffice/users?q=daniel', {}, admin.cookie)).json()) as { users: AdminUser[] }
    expect(users.users[0]!.groups).toEqual([{ id: 'g1', name: expect.any(String), role: 'member' }])
  })

  it('refuses a second link, unknown accounts, unknown, deleted and archived groups', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const daniel = await loginAs('daniel@example.com', 'Daniel')
    await addGroup('g2', 'Segundo')
    await addGroup('g3', 'Terceiro')
    await addGroup('g4', 'Quarto')
    await env.DB.prepare("UPDATE groups SET archived_at = '2026-01-01T00:00:00.000Z' WHERE id = 'g3'").run()
    await env.DB.prepare("UPDATE groups SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = 'g4'").run()
    expect((await add(daniel.userId, 'g2', admin.cookie)).status).toBe(201)
    expect((await add(daniel.userId, 'g2', admin.cookie)).status).toBe(409)
    expect((await add('nao-existe', 'g2', admin.cookie)).status).toBe(404)
    expect((await add(daniel.userId, 'nao-existe', admin.cookie)).status).toBe(404)
    expect((await add(daniel.userId, 'g4', admin.cookie)).status).toBe(404)
    const archived = await add(daniel.userId, 'g3', admin.cookie)
    expect(archived.status).toBe(409)
    expect(((await archived.json()) as { error: { code: string } }).error.code).toBe('group_archived')
    expect((await post(`/backoffice/users/${daniel.userId}/groups`, {}, admin.cookie)).status).toBe(400)
  })

  it('uses the e-mail name when the account has none and suffixes a taken name', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    await memberFor('ana1@example.com', 'Ana')
    const ana = await loginAs('ana2@example.com', 'Ana')
    const semNome = await loginAs('sem.nome@example.com', '   ')
    const first = (await (await add(ana.userId, 'g1', admin.cookie)).json()) as { name: string }
    expect(first.name).toBe('Ana 2')
    const second = (await (await add(semNome.userId, 'g1', admin.cookie)).json()) as { name: string }
    expect(second.name).toBe('sem.nome')
  })

  it('respects the member and per-account group limits', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    await addGroup('cheio', 'Cheio')
    for (let n = 0; n < 30; n++) await memberFor(`p${n}@example.com`, `Pessoa ${n}`, 'cheio')
    const late = await loginAs('late@example.com', 'Late')
    const full = await add(late.userId, 'cheio', admin.cookie)
    expect(full.status).toBe(422)
    expect(((await full.json()) as { error: { code: string } }).error.code).toBe('too_many_members')
    for (let n = 0; n < 20; n++) {
      await addGroup(`gx${n}`, `Grupo ${n}`)
      await env.DB.prepare('INSERT INTO members (id, name, name_key, created_at, user_id, group_id) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), 'Late', `gx${n}:late`, new Date().toISOString(), late.userId, `gx${n}`)
        .run()
    }
    await addGroup('extra', 'Extra')
    const many = await add(late.userId, 'extra', admin.cookie)
    expect(many.status).toBe(422)
    expect(((await many.json()) as { error: { code: string } }).error.code).toBe('too_many_groups')
  })

  it('links the account to a person who was already in the group without an account', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const daniel = await loginAs('daniel@example.com', 'Daniel Gianetti')
    const borinho = await addMember('Borinho')
    const res = await post(`/backoffice/users/${daniel.userId}/groups`, { groupId: 'g1', memberId: borinho }, admin.cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ groupId: 'g1', memberId: borinho, name: 'Borinho' })
    expect(await env.DB.prepare('SELECT user_id FROM members WHERE id = ?').bind(borinho).first()).toEqual({ user_id: daniel.userId })
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE user_id = ?').bind(daniel.userId).first()).toEqual({ n: 1 })
    expect((await api('/state', {}, daniel.cookie)).status).toBe(200)
  })

  it('refuses to link to a person that is missing, taken, or when the account is already in the group', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const daniel = await loginAs('daniel@example.com', 'Daniel')
    const other = await loginAs('outro@example.com', 'Outro')
    const borinho = await addMember('Borinho')
    const livre = await addMember('Livre')
    await addGroup('g2', 'Segundo')
    const link = (userId: string, memberId: string, groupId = 'g1') => post(`/backoffice/users/${userId}/groups`, { groupId, memberId }, admin.cookie)
    expect((await link(daniel.userId, 'nao-existe')).status).toBe(404)
    expect((await link(daniel.userId, borinho, 'g2')).status).toBe(404)
    expect((await link(daniel.userId, borinho)).status).toBe(200)
    const taken = await link(other.userId, borinho)
    expect(taken.status).toBe(409)
    expect(((await taken.json()) as { error: { code: string } }).error.code).toBe('member_taken')
    const again = await link(daniel.userId, livre)
    expect(again.status).toBe(409)
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe('already_member')
  })
})

describe('back-office shopping', () => {
  async function seed() {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const ana = await memberFor('ana@example.com', 'Ana', 'g1', 'owner')
    const event = (await (await post('/shopping/events', { name: 'Viagem' }, ana.cookie)).json()) as { id: string }
    const inEvent = (await (await post('/shopping/lists', { name: 'Mercado', eventId: event.id }, ana.cookie)).json()) as { id: string }
    const loose = (await (await post('/shopping/lists', { name: 'Churrasco' }, ana.cookie)).json()) as { id: string }
    const item = (await (await post(`/shopping/lists/${inEvent.id}/items`, { name: 'Arroz', category: 'mercearia', quantity: 1000, unit: 'kg' }, ana.cookie)).json()) as { id: string }
    await post(`/shopping/lists/${loose.id}/items`, { name: 'Carvao', category: 'outros', quantity: 1000, unit: 'un' }, ana.cookie)
    await post(`/shopping/items/${item.id}/purchases`, { quantity: 1000, total: 1500 }, ana.cookie)
    return { admin, ana, event, inEvent, loose }
  }

  const listing = async (cookie: string) => ((await (await api('/backoffice/shopping', {}, cookie)).json()) as { groups: AdminShoppingGroup[] }).groups

  it('is hidden from non-admins', async () => {
    const plain = await loginAs('comum@example.com', 'Comum')
    expect((await api('/backoffice/shopping', {}, plain.cookie)).status).toBe(404)
    expect((await api('/backoffice/shopping/lists/x', { method: 'DELETE' }, plain.cookie)).status).toBe(404)
    expect((await api('/backoffice/groups/g1/archive', { method: 'POST' }, plain.cookie)).status).toBe(404)
  })

  it('summarizes events, lists, items and spending per group', async () => {
    const { admin, ana, event, inEvent, loose } = await seed()
    await post(`/shopping/lists/${inEvent.id}/bill`, { memberIds: [ana.id], date: '2026-12-31' }, ana.cookie)
    const groups = await listing(admin.cookie)
    const group = groups.find((item) => item.id === 'g1')!
    expect(group.events).toHaveLength(1)
    expect(group.events[0]).toMatchObject({ id: event.id, name: 'Viagem', deleted: false })
    expect(group.events[0]?.lists[0]).toMatchObject({ id: inEvent.id, items: 1, bought: 1, purchases: 1, spentCents: 1500, billedCents: 1500 })
    expect(group.loose).toHaveLength(1)
    expect(group.loose[0]).toMatchObject({ id: loose.id, items: 1, bought: 0, spentCents: 0 })
  })

  it('reports shopping totals in the overview and counts in the group list', async () => {
    const { admin } = await seed()
    const body = (await (await overview(admin.cookie)).json()) as OverviewResponse
    expect(body.totals).toMatchObject({ events: 1, lists: 2, items: 2, purchases: 1, spentCents: 1500, billedCents: 0 })
    const groups = (await (await api('/backoffice/groups', {}, admin.cookie)).json()) as { groups: AdminGroup[] }
    expect(groups.groups.find((item) => item.id === 'g1')).toMatchObject({ events: 1, lists: 2 })
  })

  it('soft deletes and restores lists and events', async () => {
    const { admin, ana, event, inEvent } = await seed()
    expect((await api(`/backoffice/shopping/lists/${inEvent.id}`, { method: 'DELETE' }, admin.cookie)).status).toBe(204)
    expect((await api('/backoffice/shopping/lists/nope', { method: 'DELETE' }, admin.cookie)).status).toBe(404)
    let group = (await listing(admin.cookie)).find((item) => item.id === 'g1')!
    expect(group.events[0]?.lists).toHaveLength(1)
    expect(group.events[0]?.lists[0]?.deleted).toBe(true)
    expect(((await (await api('/shopping', {}, ana.cookie)).json()) as { lists: { id: string }[] }).lists.map((item) => item.id)).not.toContain(inEvent.id)
    expect((await api(`/backoffice/shopping/lists/${inEvent.id}/restore`, { method: 'POST' }, admin.cookie)).status).toBe(204)
    expect((await api(`/backoffice/shopping/lists/${inEvent.id}/restore`, { method: 'POST' }, admin.cookie)).status).toBe(404)

    expect((await api(`/backoffice/shopping/events/${event.id}`, { method: 'DELETE' }, admin.cookie)).status).toBe(204)
    expect((await api('/backoffice/shopping/events/nope', { method: 'DELETE' }, admin.cookie)).status).toBe(404)
    group = (await listing(admin.cookie)).find((item) => item.id === 'g1')!
    expect(group.events[0]?.deleted).toBe(true)
    expect(group.loose).toHaveLength(2)
    expect((await api(`/backoffice/shopping/events/${event.id}/restore`, { method: 'POST' }, admin.cookie)).status).toBe(204)
    expect((await api(`/backoffice/shopping/events/${event.id}/restore`, { method: 'POST' }, admin.cookie)).status).toBe(404)
  })

  it('refuses to restore a template event while another one is active', async () => {
    const { admin, ana } = await seed()
    const key = SHOPPING_TEMPLATES[0]!.key
    const create = async () => ((await (await post(`/shopping/templates/${key}`, {}, ana.cookie)).json()) as { eventId: string }).eventId
    const first = await create()
    expect((await api(`/backoffice/shopping/events/${first}`, { method: 'DELETE' }, admin.cookie)).status).toBe(204)
    expect(await create()).not.toBe(first)
    expect((await api(`/backoffice/shopping/events/${first}/restore`, { method: 'POST' }, admin.cookie)).status).toBe(409)
  })

  it('moves a template list into another event of the same template', async () => {
    const { ana } = await seed()
    const key = SHOPPING_TEMPLATES[0]!.key
    const create = async () => ((await (await post(`/shopping/templates/${key}`, {}, ana.cookie)).json()) as { eventId: string }).eventId
    const first = await create()
    await post(`/shopping/events/${first}/archive`, {}, ana.cookie)
    const second = await create()
    const data = (await (await api('/shopping', {}, ana.cookie)).json()) as { lists: { id: string; eventId: string | null }[] }
    const moved = data.lists.find((list) => list.eventId === first)!
    const res = await api(`/shopping/lists/${moved.id}`, { method: 'PATCH', body: JSON.stringify({ eventId: second }) }, ana.cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: moved.id, eventId: second })
  })

  it('archives, moves and inspects lists and events', async () => {
    const { admin, event, inEvent, loose } = await seed()
    const put = (path: string, body: unknown) => api(path, { method: 'PUT', body: JSON.stringify(body) }, admin.cookie)
    const act = (path: string) => api(path, { method: 'POST' }, admin.cookie)

    const items = (await (await api(`/backoffice/shopping/lists/${inEvent.id}/items`, {}, admin.cookie)).json()) as { items: AdminShoppingItem[] }
    expect(items.items).toHaveLength(1)
    expect(items.items[0]).toMatchObject({ name: 'Arroz', purchases: 1, spentCents: 1500, assignees: [] })
    expect((await api('/backoffice/shopping/lists/nope/items', {}, admin.cookie)).status).toBe(404)

    expect((await act(`/backoffice/shopping/lists/${loose.id}/archive`)).status).toBe(204)
    expect((await act(`/backoffice/shopping/lists/${loose.id}/unarchive`)).status).toBe(204)
    expect((await act('/backoffice/shopping/lists/nope/archive')).status).toBe(404)
    expect((await act('/backoffice/shopping/lists/nope/unarchive')).status).toBe(404)
    expect((await act(`/backoffice/shopping/events/${event.id}/archive`)).status).toBe(204)
    expect((await act(`/backoffice/shopping/events/${event.id}/unarchive`)).status).toBe(204)
    expect((await act('/backoffice/shopping/events/nope/archive')).status).toBe(404)
    expect((await act('/backoffice/shopping/events/nope/unarchive')).status).toBe(404)

    expect((await put(`/backoffice/shopping/lists/${loose.id}/event`, { eventId: event.id })).status).toBe(204)
    let group = (await listing(admin.cookie)).find((item) => item.id === 'g1')!
    expect(group.events[0]?.lists.map((item) => item.id)).toContain(loose.id)
    expect(group.loose).toHaveLength(0)
    expect((await put(`/backoffice/shopping/lists/${loose.id}/event`, { eventId: null })).status).toBe(204)
    group = (await listing(admin.cookie)).find((item) => item.id === 'g1')!
    expect(group.loose.map((item) => item.id)).toEqual([loose.id])
    expect((await put(`/backoffice/shopping/lists/${loose.id}/event`, { eventId: 'nope' })).status).toBe(404)
    expect((await put('/backoffice/shopping/lists/nope/event', { eventId: null })).status).toBe(404)

    await addGroup('g2')
    await env.DB.prepare("INSERT INTO shopping_events (id, group_id, name, created_at) VALUES ('foreign', 'g2', 'Outro', 'x')").run()
    expect((await put(`/backoffice/shopping/lists/${loose.id}/event`, { eventId: 'foreign' })).status).toBe(404)
  })

  it('archives and reactivates a group', async () => {
    const { admin, ana } = await seed()
    expect((await api('/backoffice/groups/g1/archive', { method: 'POST' }, admin.cookie)).status).toBe(204)
    expect((await api('/backoffice/groups/g1/archive', { method: 'POST' }, admin.cookie)).status).toBe(204)
    expect((await post('/shopping/lists', { name: 'Nova' }, ana.cookie)).status).toBe(409)
    const archived = (await (await api('/backoffice/groups', {}, admin.cookie)).json()) as { groups: AdminGroup[] }
    expect(archived.groups.find((item) => item.id === 'g1')?.archived).toBe(true)
    expect((await api('/backoffice/groups/g1/unarchive', { method: 'POST' }, admin.cookie)).status).toBe(204)
    expect((await post('/shopping/lists', { name: 'Nova' }, ana.cookie)).status).toBe(201)
    expect((await api('/backoffice/groups/nope/archive', { method: 'POST' }, admin.cookie)).status).toBe(404)
    expect((await api('/backoffice/groups/nope/unarchive', { method: 'POST' }, admin.cookie)).status).toBe(404)
  })
})
