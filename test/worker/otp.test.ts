import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import app from '../../src/worker/index'
import { loginEmail } from '../../src/worker/mailer'
import { services } from '../../src/worker/services'
import { resetDb } from './helpers'

type Sent = { to: string; code: string; minutes: number }

let sent: Sent[] = []
const realMailer = services.mailer

function call(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request(`https://racha.test/api${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'racha', ...headers },
        body: JSON.stringify(body),
      }),
      env,
    ),
  )
}

const requestCode = (email: string, ip = '203.0.113.1') => call('/auth/otp/request', { email }, { 'CF-Connecting-IP': ip })
const verify = (email: string, code: string, ip = '203.0.113.1') => call('/auth/otp/verify', { email, code }, { 'CF-Connecting-IP': ip })

function lastCode(): string {
  return sent[sent.length - 1]!.code
}

function wrongCode(): string {
  return lastCode() === '000000' ? '111111' : '000000'
}

beforeEach(async () => {
  await resetDb()
  sent = []
  services.mailer = () => ({
    async sendLoginCode(to, code, minutes) {
      sent.push({ to, code, minutes })
    },
    async sendFeedback() {},
  })
})

afterEach(() => {
  services.mailer = realMailer
})

describe('otp request', () => {
  it('sends a six digit code and stores only its hash', async () => {
    const res = await requestCode('Ana@Example.com ')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, resendIn: 30, expiresIn: 600 })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.to).toBe('ana@example.com')
    expect(sent[0]!.code).toMatch(/^\d{6}$/)
    expect(sent[0]!.minutes).toBe(10)
    const row = await env.DB.prepare('SELECT code_hash, client, attempts FROM login_codes').first<{ code_hash: string; client: string; attempts: number }>()
    expect(row!.code_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(row!.code_hash).not.toContain(sent[0]!.code)
    expect(row!.client).toMatch(/^[0-9a-f]{32}$/)
    expect(row!.attempts).toBe(0)
  })

  it('answers the same for any address and rejects malformed ones', async () => {
    expect((await requestCode('qualquer@example.com')).status).toBe(200)
    expect((await call('/auth/otp/request', { email: 'sem-arroba' })).status).toBe(400)
    expect((await call('/auth/otp/request', {})).status).toBe(400)
  })

  it('asks to wait between codes for the same address', async () => {
    await requestCode('ana@example.com')
    const res = await requestCode('ana@example.com')
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(sent).toHaveLength(1)
  })

  async function age(): Promise<void> {
    await env.DB.prepare('UPDATE login_codes SET created_at = created_at - 60, expires_at = expires_at - 60').run()
  }

  it('limits codes per address per hour', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await requestCode('ana@example.com', `203.0.113.${10 + i}`)).status).toBe(200)
      await age()
    }
    const res = await requestCode('ana@example.com', '203.0.113.99')
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(3000)
    expect((await requestCode('outra@example.com', '203.0.113.99')).status).toBe(200)
  })

  it('limits codes per client per hour', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await requestCode(`pessoa${i}@example.com`)).status).toBe(200)
    }
    expect((await requestCode('mais@example.com')).status).toBe(429)
    expect((await requestCode('mais@example.com', '203.0.113.50')).status).toBe(200)
  })

  it('fails closed without the pepper or the mail settings', async () => {
    const original = env.AUTH_PEPPER
    try {
      env.AUTH_PEPPER = undefined
      expect((await requestCode('ana@example.com')).status).toBe(503)
      expect((await verify('ana@example.com', '123456')).status).toBe(503)
      env.AUTH_PEPPER = 'curta'
      expect((await requestCode('ana@example.com')).status).toBe(503)
    } finally {
      env.AUTH_PEPPER = original
    }
    services.mailer = realMailer
    const res = await requestCode('ana@example.com')
    expect(res.status).toBe(503)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_configured')
  })

  it('drops the code and reports when the e-mail cannot be sent', async () => {
    services.mailer = () => ({
      async sendLoginCode() {
        throw new Error('smtp fora do ar')
      },
      async sendFeedback() {},
    })
    const res = await requestCode('ana@example.com')
    expect(res.status).toBe(503)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('mail_failed')
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM login_codes').first<{ n: number }>())!.n).toBe(0)
  })
})

describe('otp verify', () => {
  it('signs in with the right code and sets a safe session cookie', async () => {
    await requestCode('Ana.Silva@Example.com')
    const res = await verify('ana.silva@example.com', lastCode())
    expect(res.status).toBe(200)
    const cookie = res.headers.get('Set-Cookie')!
    expect(cookie).toMatch(/^racha_session=[0-9a-f]{64};/)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain('Max-Age=7776000')
    const body = (await res.json()) as { user: { email: string; name: string; isAdmin: boolean } }
    expect(body.user).toMatchObject({ email: 'ana.silva@example.com', name: 'Ana Silva', isAdmin: false })

    const token = /racha_session=([0-9a-f]+)/.exec(cookie)![1]!
    const stored = await env.DB.prepare('SELECT id FROM sessions').all<{ id: string }>()
    expect(stored.results.some((row) => row.id === token)).toBe(false)
    const me = await app.fetch(new Request('https://racha.test/api/auth/me', { headers: { Cookie: `racha_session=${token}` } }), env)
    expect(((await me.json()) as { user: { email: string } }).user.email).toBe('ana.silva@example.com')
  })

  it('removes the codes after a successful login and keeps one user per address', async () => {
    await requestCode('ana@example.com')
    await verify('ana@example.com', lastCode())
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM login_codes').first<{ n: number }>())!.n).toBe(0)
    await env.DB.prepare('DELETE FROM login_codes').run()
    await requestCode('ANA@example.com')
    expect((await verify('ana@example.com', lastCode())).status).toBe(200)
    const users = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'ana@example.com'").first<{ n: number }>()
    expect(users!.n).toBe(1)
  })

  it('rejects a wrong code and counts the attempts', async () => {
    await requestCode('ana@example.com')
    const first = await verify('ana@example.com', wrongCode())
    expect(first.status).toBe(400)
    expect(((await first.json()) as { error: { message: string } }).error.message).toBe('Código incorreto. Restam 4 tentativas.')
    const second = await verify('ana@example.com', wrongCode())
    expect(((await second.json()) as { error: { message: string } }).error.message).toBe('Código incorreto. Restam 3 tentativas.')
  })

  it('burns the code after five attempts, even for the right one', async () => {
    await requestCode('ana@example.com')
    const code = lastCode()
    for (let i = 0; i < 4; i++) expect((await verify('ana@example.com', wrongCode())).status).toBe(400)
    const fifth = await verify('ana@example.com', wrongCode())
    expect(((await fifth.json()) as { error: { message: string } }).error.message).toBe('Código incorreto. Peça um novo código.')
    const sixth = await verify('ana@example.com', code)
    expect(sixth.status).toBe(400)
    expect(((await sixth.json()) as { error: { code: string } }).error.code).toBe('code_exhausted')
  })

  it('rejects an expired code', async () => {
    await requestCode('ana@example.com')
    await env.DB.prepare('UPDATE login_codes SET expires_at = expires_at - 601').run()
    const res = await verify('ana@example.com', lastCode())
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe('Código expirado ou inválido. Peça um novo código.')
  })

  it('rejects codes that were never requested and malformed input', async () => {
    expect((await verify('ana@example.com', '123456')).status).toBe(400)
    expect((await call('/auth/otp/verify', { email: 'ana@example.com', code: '12' })).status).toBe(400)
    expect((await call('/auth/otp/verify', { email: 'ana@example.com', code: 'abcdef' })).status).toBe(400)
  })

  it('only accepts the latest code', async () => {
    await requestCode('ana@example.com')
    const old = lastCode()
    await env.DB.prepare('UPDATE login_codes SET created_at = created_at - 60').run()
    await requestCode('ana@example.com')
    const fresh = lastCode()
    if (old !== fresh) expect((await verify('ana@example.com', old)).status).toBe(400)
    expect((await verify('ana@example.com', fresh)).status).toBe(200)
  })

  it('locks a client after five wrong codes in two hours', async () => {
    for (let i = 0; i < 5; i++) await verify('x@example.com', '123456', '203.0.113.77')
    const res = await verify('x@example.com', '123456', '203.0.113.77')
    expect(res.status).toBe(429)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('too_many_attempts')
    expect((await verify('x@example.com', '123456', '203.0.113.78')).status).toBe(400)
  })

  it('does not lock a client for typos on a live code', async () => {
    await requestCode('ana@example.com')
    for (let i = 0; i < 4; i++) await verify('ana@example.com', wrongCode())
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_attempts').first<{ n: number }>())!.n).toBe(0)
  })

  it('clears the failures after a right code', async () => {
    await verify('ana@example.com', '123456')
    await requestCode('ana@example.com')
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_attempts').first<{ n: number }>())!.n).toBe(1)
    await verify('ana@example.com', lastCode())
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_attempts').first<{ n: number }>())!.n).toBe(0)
  })
})

describe('login e-mail', () => {
  it('is short, in Portuguese, with the code and the validity and no links', () => {
    const { subject, text } = loginEmail('123456', 10, 'https://racha.example')
    expect(subject).toBe('123456 é o seu código do Racha')
    expect(text).toContain('123456')
    expect(text).toContain('10 minutos')
    expect(text).not.toMatch(/https?:/)
  })
})
