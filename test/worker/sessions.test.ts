import { SELF, env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADMIN_EMAIL, api, loginAs, post, resetDb, sha256Hex } from './helpers'

beforeEach(resetDb)

type Me = { user: { email: string; isAdmin: boolean; googlePhoto?: boolean } | null; googleClientId: string | null }

async function me(cookie: string | null): Promise<Me> {
  return (await (await api('/auth/me', {}, cookie)).json()) as Me
}

describe('auth me', () => {
  it('answers anonymously with the client id', async () => {
    expect(await me(null)).toEqual({ user: null, googleClientId: 'teste.apps.googleusercontent.com' })
  })

  it('returns the account of the session', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const body = await me(session.cookie)
    expect(body.user).toMatchObject({ email: 'ana@example.com', name: 'Ana', isAdmin: false })
  })

  it('flags admins from ADMIN_EMAILS ignoring case and spaces', async () => {
    const session = await loginAs(ADMIN_EMAIL, 'Admin')
    expect((await me(session.cookie)).user?.isAdmin).toBe(true)
    const other = await loginAs('OUTRO@example.com', 'Outro')
    expect((await me(other.cookie)).user?.isAdmin).toBe(true)
  })

  it('is not admin when the list is empty', async () => {
    const original = env.ADMIN_EMAILS
    try {
      env.ADMIN_EMAILS = undefined
      const session = await loginAs(ADMIN_EMAIL, 'Admin')
      expect((await me(session.cookie)).user?.isAdmin).toBe(false)
    } finally {
      env.ADMIN_EMAILS = original
    }
  })
})

describe('sessions', () => {
  it('requires a valid session for data routes', async () => {
    for (const path of ['/state', '/export', '/entries/x/receipt']) {
      const res = await api(path, {}, null)
      expect(res.status).toBe(401)
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('unauthorized')
    }
    expect((await api('/state', {}, 'racha_session=invalido')).status).toBe(401)
    expect((await api('/nada', {}, null)).status).toBe(401)
    expect((await api('/nada')).status).toBe(404)
  })

  it('sets safe headers', async () => {
    const res = await api('/state')
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('rejects expired sessions and clears the cookie', async () => {
    const session = await loginAs('ana@example.com', 'Ana', -10)
    const res = await api('/state', {}, session.cookie)
    expect(res.status).toBe(401)
    expect(res.headers.get('Set-Cookie')).toContain('racha_session=;')
  })

  it('keeps long sessions as they are', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const res = await api('/state', {}, session.cookie)
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })

  it('renews sessions with less than thirty days left', async () => {
    const session = await loginAs('ana@example.com', 'Ana', 10 * 24 * 60 * 60)
    const res = await api('/groups', {}, session.cookie)
    expect(res.status).toBe(200)
    expect(res.headers.get('Set-Cookie')).toContain(`racha_session=${session.token}`)
    const row = await env.DB.prepare('SELECT expires_at FROM sessions WHERE id = ?').bind(await sha256Hex(session.token)).first<{ expires_at: number }>()
    const left = row!.expires_at - Math.floor(Date.now() / 1000)
    expect(left).toBeGreaterThan(89 * 24 * 60 * 60)
  })

  it('logs out by deleting the session', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const res = await post('/auth/logout', {}, session.cookie)
    expect(res.status).toBe(204)
    expect(res.headers.get('Set-Cookie')).toContain('racha_session=;')
    expect((await api('/state', {}, session.cookie)).status).toBe(401)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id = ?').bind(await sha256Hex(session.token)).first<{ n: number }>())!.n).toBe(0)
    expect((await post('/auth/logout', {}, null)).status).toBe(204)
  })

  it('keeps other sessions of the same user after one logout', async () => {
    const first = await loginAs('ana@example.com', 'Ana')
    const second = await loginAs('ana@example.com', 'Ana')
    await post('/auth/logout', {}, first.cookie)
    expect((await api('/groups', {}, second.cookie)).status).toBe(200)
  })
})

describe('csrf', () => {
  const body = JSON.stringify({ name: 'Ana' })

  it('refuses changes without the custom header', async () => {
    const res = await SELF.fetch('https://racha.test/api/groups/g1/members', {
      method: 'POST',
      headers: { Cookie: (await loginAs('c@example.com', 'C')).cookie, 'Content-Type': 'application/json' },
      body,
    })
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('forbidden_origin')
  })

  it('refuses another origin even with the header', async () => {
    const res = await SELF.fetch('https://racha.test/api/groups/g1/members', {
      method: 'POST',
      headers: {
        Cookie: (await loginAs('c@example.com', 'C')).cookie,
        'Content-Type': 'application/json',
        'X-Requested-With': 'racha',
        Origin: 'https://evil.example.com',
      },
      body,
    })
    expect(res.status).toBe(403)
  })

  it('accepts the same origin and does not guard reads', async () => {
    const cookie = (await loginAs(ADMIN_EMAIL, 'C')).cookie
    const same = await SELF.fetch('https://racha.test/api/groups/g1/members', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Requested-With': 'racha', Origin: 'https://racha.test' },
      body,
    })
    expect(same.status).toBe(201)
    expect((await SELF.fetch('https://racha.test/api/groups/g1/state', { headers: { Cookie: cookie } })).status).toBe(200)
  })
})

describe('admin export', () => {
  it('exports the state with the admin key and no session', async () => {
    const res = await api('/admin/export', { headers: { 'X-Admin-Key': 'chave-admin-de-teste-com-32-caracteres' } }, null)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="racha-\d{4}-\d{2}-\d{2}\.json"$/)
    const body = (await res.json()) as { groups: { currency: string; groupId: string }[] }
    expect(body.groups.map((group) => group.groupId)).toEqual(['g1'])
    expect(body.groups[0]?.currency).toBe('BRL')
    expect((await api('/admin/export', {}, null)).status).toBe(401)
  })
})
