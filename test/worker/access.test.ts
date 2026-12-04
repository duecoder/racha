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
