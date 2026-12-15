import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { api, resetDb } from './helpers'

const ADMIN = 'chave-admin-de-teste-com-32-caracteres'

function admin(path: string, init: RequestInit = {}, key: string | null = ADMIN): Promise<Response> {
  const headers = new Headers(init.headers)
  if (key !== null) headers.set('X-Admin-Key', key)
  return api(`/admin${path}`, { ...init, headers }, null)
}

async function lockClient(ip: string): Promise<void> {
  for (let i = 0; i < 5; i++) await admin('/stats', { headers: { 'CF-Connecting-IP': ip } }, 'errada')
}

beforeEach(resetDb)

describe('back-office auth', () => {
  it('rejects missing and wrong keys, and a user session does not work', async () => {
    expect((await admin('/stats', {}, null)).status).toBe(401)
    expect((await admin('/stats', {}, 'errada')).status).toBe(401)
    expect((await api('/admin/stats')).status).toBe(401)
  })

  it('does not need a user session', async () => {
    expect((await admin('/stats')).status).toBe(200)
  })

  it('fails closed when the admin key is missing or short', async () => {
    const original = env.ADMIN_KEY
    try {
      env.ADMIN_KEY = undefined
      expect((await admin('/stats')).status).toBe(503)
      env.ADMIN_KEY = 'curta'
      expect((await admin('/stats', {}, 'curta')).status).toBe(503)
    } finally {
      env.ADMIN_KEY = original
    }
  })

  it('accepts any key of a comma separated list and ignores short entries', async () => {
    const original = env.ADMIN_KEY
    const second = 'segunda-chave-admin-com-mais-de-32-caracteres'
    try {
      env.ADMIN_KEY = `${ADMIN}, curta ,${second}`
      expect((await admin('/stats')).status).toBe(200)
      expect((await admin('/stats', {}, second)).status).toBe(200)
      expect((await admin('/stats', {}, 'curta')).status).toBe(401)
    } finally {
      env.ADMIN_KEY = original
    }
  })

  it('locks the client after five wrong admin keys, even for the right one', async () => {
    for (let i = 0; i < 4; i++) expect((await admin('/stats', {}, 'errada')).status).toBe(401)
    expect((await admin('/stats', {}, 'errada')).status).toBe(429)
    expect((await admin('/stats')).status).toBe(429)
  })

  it('clears admin failures after a right key and ignores empty keys', async () => {
    for (let i = 0; i < 3; i++) await admin('/stats', {}, 'errada')
    expect((await admin('/stats')).status).toBe(200)
    for (let i = 0; i < 6; i++) expect((await admin('/stats', {}, '')).status).toBe(401)
    for (let i = 0; i < 4; i++) expect((await admin('/stats', {}, 'errada')).status).toBe(401)
  })
})

describe('back-office locks', () => {
  it('reports stats and lists locked clients without exposing the full id', async () => {
    await lockClient('203.0.113.7')
    const stats = (await (await admin('/stats')).json()) as { lockedClients: number; trackedClients: number; users: number }
    expect(stats.lockedClients).toBe(1)
    expect(stats.trackedClients).toBe(1)
    expect(stats.users).toBe(1)
    const { clients } = (await (await admin('/locks')).json()) as {
      clients: { client: string; failures: number; lockedFor: number }[]
    }
    expect(clients).toHaveLength(1)
    expect(clients[0]!.client).toMatch(/^[0-9a-f]{8}$/)
    expect(clients[0]!.lockedFor).toBeGreaterThan(7000)
  })

  it('releases one client by prefix and lets it in again', async () => {
    await lockClient('203.0.113.7')
    await lockClient('203.0.113.8')
    const { clients } = (await (await admin('/locks')).json()) as { clients: { client: string }[] }
    const res = await admin(`/locks/${clients[0]!.client}`, { method: 'DELETE' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ released: 1 })
    const left = (await (await admin('/locks')).json()) as { clients: unknown[] }
    expect(left.clients).toHaveLength(1)
  })

  it('validates the prefix and 404s on unknown ones', async () => {
    expect((await admin('/locks/xyz', { method: 'DELETE' })).status).toBe(400)
    expect((await admin('/locks/abcdef12', { method: 'DELETE' })).status).toBe(404)
  })

  it('releases everyone at once', async () => {
    await lockClient('203.0.113.7')
    await lockClient('203.0.113.8')
    const res = await admin('/locks', { method: 'DELETE' })
    expect(await res.json()).toEqual({ released: 2 })
    const after = await admin('/stats', { headers: { 'CF-Connecting-IP': '203.0.113.7' } })
    expect(after.status).toBe(200)
  })
})
