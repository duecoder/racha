import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { KEY, api, post, resetDb } from './helpers'

beforeEach(resetDb)

describe('access key', () => {
  it('rejects a missing key', async () => {
    const res = await api('/state', {}, null)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: { code: 'unauthorized', message: 'Código de acesso inválido' } })
  })

  it('rejects a wrong key', async () => {
    expect((await api('/state', {}, 'errada')).status).toBe(401)
  })

  it('accepts the right key and sets safe headers', async () => {
    const res = await api('/state', {}, KEY)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('also protects unknown routes and keeps the error format', async () => {
    expect((await api('/nada', {}, null)).status).toBe(401)
    const res = await api('/nada')
    expect(res.status).toBe(404)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_found')
  })

  it('fails closed when the key is missing or too short', async () => {
    const original = env.GROUP_KEY
    try {
      env.GROUP_KEY = undefined
      expect((await api('/state')).status).toBe(503)
      env.GROUP_KEY = '12345'
      expect((await api('/state', {}, '12345')).status).toBe(503)
    } finally {
      env.GROUP_KEY = original
    }
  })
})

describe('request handling', () => {
  it('returns 413 for large bodies', async () => {
    const res = await post('/members', { name: 'a'.repeat(20_000) })
    expect(res.status).toBe(413)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('payload_too_large')
  })

  it('returns 400 for malformed json and invalid shapes', async () => {
    const bad = await api('/members', { method: 'POST', body: '{nope' })
    expect(bad.status).toBe(400)
    const shape = await post('/members', { name: 42 })
    expect(shape.status).toBe(400)
    expect(((await shape.json()) as { error: { code: string } }).error.code).toBe('invalid_request')
  })
})

describe('attempt limit', () => {
  const wrong = () => api('/state', {}, 'errada')

  async function failures(): Promise<number> {
    const row = await env.DB.prepare('SELECT failures FROM auth_attempts').first<{ failures: number }>()
    return row?.failures ?? 0
  }

  it('locks the client for two hours after five wrong codes', async () => {
    for (let i = 0; i < 4; i++) expect((await wrong()).status).toBe(401)
    const fifth = await wrong()
    expect(fifth.status).toBe(429)
    expect(Number(fifth.headers.get('Retry-After'))).toBeGreaterThan(7190)
    expect(((await fifth.json()) as { error: { code: string } }).error.code).toBe('too_many_attempts')
  })

  it('refuses even the right code while locked, without counting further', async () => {
    for (let i = 0; i < 5; i++) await wrong()
    expect((await api('/state', {}, KEY)).status).toBe(429)
    expect((await wrong()).status).toBe(429)
    expect(await failures()).toBe(5)
  })

  it('does not count requests with no code', async () => {
    for (let i = 0; i < 8; i++) expect((await api('/state', {}, null)).status).toBe(401)
    expect(await failures()).toBe(0)
    expect((await api('/state', {}, '')).status).toBe(401)
    expect(await failures()).toBe(0)
  })

  it('clears the failures after a right code', async () => {
    for (let i = 0; i < 3; i++) await wrong()
    expect(await failures()).toBe(3)
    expect((await api('/state', {}, KEY)).status).toBe(200)
    expect(await failures()).toBe(0)
    for (let i = 0; i < 4; i++) expect((await wrong()).status).toBe(401)
  })

  it('unlocks once the lockout has passed and starts counting again', async () => {
    for (let i = 0; i < 5; i++) await wrong()
    await env.DB.prepare('UPDATE auth_attempts SET locked_until = locked_until - 7201, window_start = window_start - 7201').run()
    expect((await api('/state', {}, KEY)).status).toBe(200)
    for (let i = 0; i < 5; i++) await wrong()
    await env.DB.prepare('UPDATE auth_attempts SET locked_until = locked_until - 7201, window_start = window_start - 7201').run()
    expect((await wrong()).status).toBe(401)
    expect(await failures()).toBe(1)
  })

  it('forgets old failures outside the window', async () => {
    for (let i = 0; i < 4; i++) await wrong()
    await env.DB.prepare('UPDATE auth_attempts SET window_start = window_start - 7201').run()
    expect((await wrong()).status).toBe(401)
    expect(await failures()).toBe(1)
  })

  it('tracks each client separately', async () => {
    const from = (ip: string) => api('/state', { headers: { 'CF-Connecting-IP': ip } }, 'errada')
    for (let i = 0; i < 5; i++) await from('203.0.113.7')
    expect((await from('203.0.113.7')).status).toBe(429)
    expect((await from('203.0.113.8')).status).toBe(401)
  })

  it('stores only a hash of the address', async () => {
    await api('/state', { headers: { 'CF-Connecting-IP': '203.0.113.9' } }, 'errada')
    const row = await env.DB.prepare('SELECT client FROM auth_attempts').first<{ client: string }>()
    expect(row?.client).toMatch(/^[0-9a-f]{32}$/)
  })
})
