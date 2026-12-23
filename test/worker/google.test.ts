import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetGoogleKeys } from '../../src/worker/google'
import app from '../../src/worker/index'
import { avatarOf, resetDb } from './helpers'

const CLIENT_ID = 'teste.apps.googleusercontent.com'
const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }

type Pair = { privateKey: CryptoKey; jwk: JsonWebKey & { kid: string } }

async function makePair(kid: string): Promise<Pair> {
  const pair = (await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey
  return { privateKey: pair.privateKey, jwk: { ...jwk, kid, alg: 'RS256', use: 'sig' } }
}

function b64(value: string | ArrayBuffer): string {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value)
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function sign(pair: Pair, claims: Record<string, unknown>, header: Record<string, unknown> = {}): Promise<string> {
  const head = b64(JSON.stringify({ alg: 'RS256', kid: pair.jwk.kid, typ: 'JWT', ...header }))
  const body = b64(JSON.stringify(claims))
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`))
  return `${head}.${body}.${b64(signature)}`
}

function claims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000)
  return {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'sub-123',
    email: 'Gente@Example.com',
    email_verified: true,
    name: 'Gente Boa',
    picture: 'https://lh3.googleusercontent.com/a/abc=s96-c',
    iat: now,
    exp: now + 3600,
    ...overrides,
  }
}

function loginWith(credential: string): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request('https://racha.test/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'racha' },
        body: JSON.stringify({ credential }),
      }),
      env,
    ),
  )
}

let pair: Pair
let fetchMock: ReturnType<typeof vi.fn>

const PHOTO_BYTES = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70])
const PHOTO_URL = `data:image/jpeg;base64,${btoa(String.fromCharCode(...PHOTO_BYTES))}`

function photo(): Response {
  return new Response(PHOTO_BYTES, { headers: { 'Content-Type': 'image/jpeg' } })
}

function serveKeys(...pairs: Pair[]): void {
  fetchMock.mockImplementation(async (url: string) =>
    url.includes('googleapis.com')
      ? Response.json({ keys: pairs.map((item) => item.jwk) }, { headers: { 'Cache-Control': 'public, max-age=3600' } })
      : photo(),
  )
}

function certCalls(): number {
  return fetchMock.mock.calls.filter(([url]) => String(url).includes('googleapis.com')).length
}

function photoCalls(): string[] {
  return fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('googleusercontent.com'))
}

async function userRow(email = 'gente@example.com') {
  return env.DB.prepare('SELECT avatar, avatar_google FROM users WHERE email = ?').bind(email).first<{ avatar: string | null; avatar_google: string | null }>()
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code
}

beforeEach(async () => {
  await resetDb()
  resetGoogleKeys()
  pair = await makePair('kid-1')
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  serveKeys(pair)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('google login', () => {
  it('accepts a valid token, creates the user and starts a session', async () => {
    const res = await loginWith(await sign(pair, claims()))
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledWith('https://www.googleapis.com/oauth2/v3/certs')
    expect(res.headers.get('Set-Cookie')).toMatch(/^racha_session=[0-9a-f]{64}; .*HttpOnly/)
    const body = (await res.json()) as { user: { email: string; name: string; avatar: string }; googleClientId: string }
    expect(body.user).toMatchObject({ email: 'gente@example.com', name: 'Gente Boa' })
    expect(await avatarOf(body.user.avatar)).toBe(PHOTO_URL)
    expect(body.googleClientId).toBe(CLIENT_ID)
    const row = await env.DB.prepare("SELECT google_sub, email_verified_at FROM users WHERE email = 'gente@example.com'").first<{ google_sub: string; email_verified_at: string }>()
    expect(row!.google_sub).toBe('sub-123')
    expect(row!.email_verified_at).toBeTruthy()
  })

  it('downloads the photo at 128px, keeps it as avatar and as google copy', async () => {
    await loginWith(await sign(pair, claims()))
    expect(photoCalls()).toEqual(['https://lh3.googleusercontent.com/a/abc=s128-c', 'https://lh3.googleusercontent.com/a/abc=s640-c'])
    expect(await userRow()).toEqual({ avatar: PHOTO_URL, avatar_google: PHOTO_URL })
  })

  it('adds the size suffix when the url has none', async () => {
    await loginWith(await sign(pair, claims({ picture: 'https://lh3.googleusercontent.com/a/abc' })))
    expect(photoCalls()).toEqual(['https://lh3.googleusercontent.com/a/abc=s128-c', 'https://lh3.googleusercontent.com/a/abc=s640-c'])
  })

  it('updates only the google copy on later logins', async () => {
    await loginWith(await sign(pair, claims()))
    await env.DB.prepare("UPDATE users SET avatar = 'data:image/jpeg;base64,AAAA', avatar_google = 'velha' WHERE email = 'gente@example.com'").run()
    await loginWith(await sign(pair, claims()))
    expect(await userRow()).toEqual({ avatar: 'data:image/jpeg;base64,AAAA', avatar_google: PHOTO_URL })
  })

  it('does not bring the photo back after the person removed it', async () => {
    await loginWith(await sign(pair, claims()))
    await env.DB.prepare("UPDATE users SET avatar = NULL WHERE email = 'gente@example.com'").run()
    await loginWith(await sign(pair, claims()))
    expect((await userRow())!.avatar).toBeNull()
  })

  it('copies the photo to an existing e-mail account without one', async () => {
    await env.DB.prepare('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)')
      .bind('u9', 'gente@example.com', 'Gente', new Date().toISOString())
      .run()
    await loginWith(await sign(pair, claims()))
    expect(await userRow()).toEqual({ avatar: PHOTO_URL, avatar_google: PHOTO_URL })
  })

  it('retries at 96px when the photo is too big, and logs in without photo if it still is', async () => {
    const big = new Response(new Uint8Array(14_000), { headers: { 'Content-Type': 'image/jpeg' } })
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('googleapis.com')
        ? Response.json({ keys: [pair.jwk] }, { headers: { 'Cache-Control': 'max-age=3600' } })
        : url.endsWith('=s128-c')
          ? big.clone()
          : photo(),
    )
    await loginWith(await sign(pair, claims()))
    expect(photoCalls().slice(0, 2)).toEqual(['https://lh3.googleusercontent.com/a/abc=s128-c', 'https://lh3.googleusercontent.com/a/abc=s96-c'])
    expect((await userRow())!.avatar).toBe(PHOTO_URL)

    await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)').bind('gente@example.com'), env.DB.prepare('DELETE FROM users WHERE email = ?').bind('gente@example.com')])
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('googleapis.com') ? Response.json({ keys: [pair.jwk] }) : new Response(new Uint8Array(14_000), { headers: { 'Content-Type': 'image/jpeg' } }),
    )
    expect((await loginWith(await sign(pair, claims()))).status).toBe(200)
    expect(await userRow()).toEqual({ avatar: null, avatar_google: null })
  })

  it.each([
    ['a failed download', () => Promise.reject(new Error('sem rede'))],
    ['an error status', () => Promise.resolve(new Response('x', { status: 404 }))],
    ['a non image answer', () => Promise.resolve(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }))],
    ['an empty answer', () => Promise.resolve(new Response(new Uint8Array(0), { headers: { 'Content-Type': 'image/jpeg' } }))],
  ])('still logs in after %s', async (_label, answer) => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('googleapis.com') ? Promise.resolve(Response.json({ keys: [pair.jwk] })) : answer(),
    )
    expect((await loginWith(await sign(pair, claims()))).status).toBe(200)
    expect((await userRow())!.avatar).toBeNull()
  })

  it('never fetches photos from other hosts', async () => {
    for (const picture of ['https://evil.example.com/a.jpg', 'http://lh3.googleusercontent.com/a', 'nao-e-url']) {
      await loginWith(await sign(pair, claims({ picture })))
    }
    expect(photoCalls()).toEqual([])
    expect((await userRow())!.avatar).toBeNull()
  })

  it('caches the keys and refetches only for an unknown key id', async () => {
    await loginWith(await sign(pair, claims()))
    await loginWith(await sign(pair, claims()))
    expect(certCalls()).toBe(1)
    const rotated = await makePair('kid-2')
    serveKeys(pair, rotated)
    expect((await loginWith(await sign(rotated, claims()))).status).toBe(200)
    expect(certCalls()).toBe(2)
    expect((await loginWith(await sign(await makePair('kid-3'), claims()))).status).toBe(401)
    expect(certCalls()).toBe(3)
  })

  it('refetches the keys once the cache has expired', async () => {
    await loginWith(await sign(pair, claims()))
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 2 * 3600 * 1000)
      await loginWith(await sign(pair, claims({ exp: Math.floor(Date.now() / 1000) + 3600 })))
    } finally {
      vi.useRealTimers()
    }
    expect(certCalls()).toBe(2)
  })

  it('links the same address to one account across Google and the sub', async () => {
    await env.DB.prepare('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)')
      .bind('u1', 'gente@example.com', 'Gente', new Date().toISOString())
      .run()
    expect((await loginWith(await sign(pair, claims()))).status).toBe(200)
    expect((await loginWith(await sign(pair, claims({ email: 'outro@example.com' })))).status).toBe(200)
    const users = await env.DB.prepare("SELECT id, google_sub, email_verified_at FROM users WHERE email NOT LIKE 'padrao%'").all<{ id: string; google_sub: string | null; email_verified_at: string | null }>()
    expect(users.results).toHaveLength(1)
    expect(users.results[0]).toMatchObject({ id: 'u1', google_sub: 'sub-123' })
    expect(users.results[0]!.email_verified_at).toBeTruthy()
  })

  it('falls back to a name from the address', async () => {
    const res = await loginWith(await sign(pair, claims({ name: undefined, email: 'maria.souza@example.com' })))
    expect(((await res.json()) as { user: { name: string } }).user.name).toBe('Maria Souza')
  })

  it.each([
    ['wrong audience', { aud: 'outro-app' }],
    ['wrong issuer', { iss: 'https://evil.example.com' }],
    ['expired token', { exp: Math.floor(Date.now() / 1000) - 600 }],
    ['unverified email', { email_verified: false }],
    ['missing email', { email: undefined }],
    ['missing subject', { sub: undefined }],
  ])('rejects %s', async (_label, override) => {
    const res = await loginWith(await sign(pair, claims(override)))
    expect(res.status).toBe(401)
    expect(await errorCode(res)).toBe('invalid_google_token')
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>())!.n).toBe(1)
  })

  it('accepts the string form of email_verified and the bare issuer', async () => {
    const res = await loginWith(await sign(pair, claims({ email_verified: 'true', iss: 'accounts.google.com' })))
    expect(res.status).toBe(200)
  })

  it('rejects a token signed by another key, a tampered body and bad shapes', async () => {
    const stranger = await makePair('kid-1')
    expect((await loginWith(await sign(stranger, claims()))).status).toBe(401)
    const good = await sign(pair, claims())
    const [head, , signature] = good.split('.') as [string, string, string]
    expect((await loginWith(`${head}.${b64(JSON.stringify(claims({ email: 'dono@example.com' })))}.${signature}`)).status).toBe(401)
    expect((await loginWith('a'.repeat(30))).status).toBe(401)
    expect((await loginWith(`${b64('{nope')}.${b64('{}')}.${b64('x')}`.padEnd(40, 'a'))).status).toBe(401)
    expect((await loginWith(await sign(pair, claims(), { alg: 'HS256' }))).status).toBe(401)
    expect((await loginWith(await sign(pair, claims(), { kid: undefined }))).status).toBe(401)
  })

  it('reports Google being unreachable', async () => {
    fetchMock.mockRejectedValue(new Error('sem rede'))
    const down = await loginWith(await sign(pair, claims()))
    expect(down.status).toBe(503)
    expect(await errorCode(down)).toBe('google_unavailable')
    fetchMock.mockResolvedValue(new Response('erro', { status: 500 }))
    expect((await loginWith(await sign(pair, claims()))).status).toBe(503)
  })

  it('fails closed without the client id and validates the body', async () => {
    const original = env.GOOGLE_CLIENT_ID
    try {
      env.GOOGLE_CLIENT_ID = undefined
      const res = await loginWith(await sign(pair, claims()))
      expect(res.status).toBe(503)
      const me = await app.fetch(new Request('https://racha.test/api/auth/me'), env)
      expect(await me.json()).toEqual({ user: null, googleClientId: null })
    } finally {
      env.GOOGLE_CLIENT_ID = original
    }
    expect((await loginWith('curto')).status).toBe(400)
  })
})
