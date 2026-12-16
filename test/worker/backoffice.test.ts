import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminGroup, AdminUser, OverviewResponse } from '../../src/shared/contract'
import { recordRequest } from '../../src/worker/telemetry'
import { ADMIN_EMAIL, addGroup, api, loginAs, memberFor, post, resetDb } from './helpers'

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
