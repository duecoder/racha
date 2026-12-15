import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import type { Context } from 'hono'
import type { ZodType } from 'zod'
import { LIMITS } from '../shared/contract'
import type { Account, MeResponse } from '../shared/contract'
import { clearFailures, clientId, readAttempt, recordFailure } from './attempts'
import { tooManyAttempts } from './auth'
import { equalBytes, hmacHex, randomDigits } from './crypto'
import { countMembers, isUniqueViolation } from './db'
import { HttpError } from './errors'
import { fetchGooglePhoto, verifyGoogleToken } from './google'
import { parseAdminEmails } from './permissions'
import { services } from './services'
import { avatarSchema, claimSchema, googleSchema, otpRequestSchema, otpVerifySchema, profileSchema } from './schemas'
import { authOf, clearSessionCookie, requireAuth, sessionToken, writeSessionCookie } from './session'
import type { AppEnv } from './session'
import {
  claimMember,
  createClaimedMember,
  createSession,
  deleteAccount,
  deleteSession,
  loadAccountRow,
  loginUser,
  nameFromEmail,
  setUserAvatar,
  updateUserName,
  adoptGoogleAvatar,
} from './users'
import type { UserRow } from './users'

function json<T extends ZodType>(schema: T) {
  return zValidator('json', schema, (result) => {
    if (!result.success) {
      const issue = result.error.issues[0]
      const path = issue?.path.join('.') ?? ''
      const detail = path ? `${path}: ${issue?.message}` : (issue?.message ?? 'dados inválidos')
      throw new HttpError(400, 'invalid_request', `Dados inválidos (${detail})`)
    }
  })
}

function pepperOf(c: Context<AppEnv>): string {
  const pepper = c.env.AUTH_PEPPER
  if (!pepper || pepper.length < LIMITS.pepperMinLength) {
    console.error('AUTH_PEPPER ausente ou com menos de 16 caracteres; recusando o login por e-mail')
    throw new HttpError(503, 'not_configured', 'O servidor ainda não foi configurado')
  }
  return pepper
}

function accountFrom(c: Context<AppEnv>, user: { id: string; email: string; name: string; avatar: string | null; memberId: string | null; googlePhoto: boolean }): Account {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    ...(user.avatar ? { avatar: user.avatar } : {}),
    isAdmin: parseAdminEmails(c.env.ADMIN_EMAILS).has(user.email.toLowerCase()),
    memberId: user.memberId,
    googlePhoto: user.googlePhoto,
  }
}

function googleClientId(c: Context<AppEnv>): string | null {
  return c.env.GOOGLE_CLIENT_ID ? c.env.GOOGLE_CLIENT_ID : null
}

async function startSession(c: Context<AppEnv>, user: UserRow) {
  const now = Math.floor(Date.now() / 1000)
  const token = await createSession(c.env.DB, user.id, now, LIMITS.sessionTtlSeconds)
  writeSessionCookie(c, token)
  const row = await loadAccountRow(c.env.DB, user.id)
  const body: MeResponse = {
    user: row ? accountFrom(c, { ...row, memberId: row.member_id, googlePhoto: row.google_photo === 1 }) : null,
    googleClientId: googleClientId(c),
  }
  return c.json(body)
}

export const authRoutes = new Hono<AppEnv>()

authRoutes.get('/me', (c) => {
  const auth = c.get('auth')
  const user: Account | null = auth ? accountFrom(c, { ...auth, id: auth.userId }) : null
  const body: MeResponse = { user, googleClientId: googleClientId(c) }
  return c.json(body)
})

authRoutes.post('/google', json(googleSchema), async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID
  if (!clientId) throw new HttpError(503, 'not_configured', 'O login com Google ainda não foi configurado')
  const now = Math.floor(Date.now() / 1000)
  const profile = await verifyGoogleToken(c.req.valid('json').credential, clientId, now)
  const user = await loginUser(
    c.env.DB,
    {
      email: profile.email,
      name: (profile.name?.trim() || nameFromEmail(profile.email)).slice(0, LIMITS.nameMax),
      avatarGoogle: await fetchGooglePhoto(profile.picture),
      googleSub: profile.sub,
    },
    new Date().toISOString(),
  )
  return startSession(c, user)
})

authRoutes.post('/otp/request', json(otpRequestSchema), async (c) => {
  const pepper = pepperOf(c)
  const mailer = services.mailer(c.env)
  const { email } = c.req.valid('json')
  const db = c.env.DB
  const now = Math.floor(Date.now() / 1000)
  const client = await clientId(c.req.raw, pepper)
  const since = now - 3600

  const [byEmail, byClient] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n, MIN(created_at) AS first, MAX(created_at) AS last FROM login_codes WHERE email = ? AND created_at > ?').bind(email, since),
    db.prepare('SELECT COUNT(*) AS n, MIN(created_at) AS first FROM login_codes WHERE client = ? AND created_at > ?').bind(client, since),
  ])
  const emailStats = byEmail!.results[0] as { n: number; first: number | null; last: number | null }
  const clientStats = byClient!.results[0] as { n: number; first: number | null }

  if (emailStats.last !== null && now - emailStats.last < LIMITS.otpResendSeconds) {
    const wait = LIMITS.otpResendSeconds - (now - emailStats.last)
    throw new HttpError(429, 'too_many_codes', 'Aguarde alguns segundos para pedir outro código.', wait)
  }
  if (emailStats.n >= LIMITS.otpEmailPerHour || clientStats.n >= LIMITS.otpClientPerHour) {
    const first = Math.min(emailStats.n >= LIMITS.otpEmailPerHour ? (emailStats.first ?? now) : now, clientStats.n >= LIMITS.otpClientPerHour ? (clientStats.first ?? now) : now)
    throw new HttpError(429, 'too_many_codes', 'Muitos códigos pedidos. Tente de novo mais tarde.', Math.max(1, first + 3600 - now))
  }

  const code = randomDigits(LIMITS.otpDigits)
  const id = crypto.randomUUID()
  await db
    .prepare('INSERT INTO login_codes (id, email, client, code_hash, attempts, created_at, expires_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
    .bind(id, email, client, await hmacHex(pepper, `${email}:${code}`), now, now + LIMITS.otpTtlSeconds)
    .run()
  try {
    await mailer.sendLoginCode(email, code, LIMITS.otpTtlSeconds / 60)
  } catch (error) {
    await db.prepare('DELETE FROM login_codes WHERE id = ?').bind(id).run()
    console.error('Falha ao enviar o código por e-mail:', error instanceof Error ? error.message : String(error))
    throw new HttpError(503, 'mail_failed', 'Não consegui enviar o e-mail agora. Tente de novo.')
  }
  return c.json({ ok: true, resendIn: LIMITS.otpResendSeconds, expiresIn: LIMITS.otpTtlSeconds })
})

authRoutes.post('/otp/verify', json(otpVerifySchema), async (c) => {
  const pepper = pepperOf(c)
  const { email, code } = c.req.valid('json')
  const db = c.env.DB
  const now = Math.floor(Date.now() / 1000)
  const failKey = await clientId(c.req.raw, `otp-verify:${pepper}`)
  const attempt = await readAttempt(db, failKey, now)
  if (attempt.lockedFor > 0) throw tooManyAttempts(attempt.lockedFor)

  const fail = async (reason: string, message: string): Promise<never> => {
    const lockedFor = await recordFailure(db, failKey, now)
    if (lockedFor > 0) throw tooManyAttempts(lockedFor)
    throw new HttpError(400, reason, message)
  }

  const row = await db
    .prepare('SELECT id, code_hash, expires_at FROM login_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1')
    .bind(email)
    .first<{ id: string; code_hash: string; expires_at: number }>()
  if (!row || row.expires_at <= now) return fail('invalid_code', 'Código expirado ou inválido. Peça um novo código.')

  const used = await db
    .prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts')
    .bind(row.id, LIMITS.otpMaxAttempts)
    .first<{ attempts: number }>()
  if (!used) return fail('code_exhausted', 'Muitas tentativas com esse código. Peça um novo código.')

  const expected = new TextEncoder().encode(row.code_hash)
  const given = new TextEncoder().encode(await hmacHex(pepper, `${email}:${code}`))
  if (!equalBytes(expected, given)) {
    const left = LIMITS.otpMaxAttempts - used.attempts
    throw new HttpError(400, 'invalid_code', left > 0 ? `Código incorreto. Restam ${left} ${left === 1 ? 'tentativa' : 'tentativas'}.` : 'Código incorreto. Peça um novo código.')
  }

  await db.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run()
  if (attempt.tracked) await clearFailures(db, failKey)
  const user = await loginUser(db, { email, name: nameFromEmail(email), avatarGoogle: null, googleSub: null }, new Date().toISOString())
  return startSession(c, user)
})

authRoutes.post('/logout', async (c) => {
  const token = sessionToken(c)
  if (token) await deleteSession(c.env.DB, token)
  clearSessionCookie(c)
  return c.body(null, 204)
})

export const meRoutes = new Hono<AppEnv>()

meRoutes.use('*', requireAuth)

meRoutes.put('/', json(profileSchema), async (c) => {
  const auth = authOf(c)
  const name = c.req.valid('json').name.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > LIMITS.nameMax) {
    throw new HttpError(422, 'invalid_name', `O nome deve ter de 1 a ${LIMITS.nameMax} caracteres`)
  }
  if (!(await updateUserName(c.env.DB, auth.userId, name))) {
    throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
  }
  return c.json({ name })
})

meRoutes.put('/avatar', json(avatarSchema), async (c) => {
  await setUserAvatar(c.env.DB, authOf(c).userId, c.req.valid('json').image)
  return c.body(null, 204)
})

meRoutes.delete('/avatar', async (c) => {
  await setUserAvatar(c.env.DB, authOf(c).userId, null)
  return c.body(null, 204)
})

meRoutes.post('/avatar/google', async (c) => {
  if (!(await adoptGoogleAvatar(c.env.DB, authOf(c).userId))) {
    throw new HttpError(404, 'not_found', 'Sua conta não tem uma foto do Google')
  }
  return c.body(null, 204)
})

meRoutes.delete('/', async (c) => {
  const auth = authOf(c)
  await deleteAccount(c.env.DB, auth.userId, auth.email)
  clearSessionCookie(c)
  return c.body(null, 204)
})

meRoutes.post('/claim', json(claimSchema), async (c) => {
  const auth = authOf(c)
  const input = c.req.valid('json')
  if ('memberId' in input) {
    const result = await claimMember(c.env.DB, auth.userId, input.memberId)
    if (result === 'missing') throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
    if (result === 'taken') throw new HttpError(409, 'member_taken', 'Essa pessoa já pertence a outra conta')
    if (result === 'has_member') throw new HttpError(409, 'already_linked', 'Sua conta já está ligada a uma pessoa')
    return c.json({ memberId: input.memberId })
  }
  const name = input.newName.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > LIMITS.nameMax) {
    throw new HttpError(422, 'invalid_name', `O nome deve ter de 1 a ${LIMITS.nameMax} caracteres`)
  }
  if ((await countMembers(c.env.DB)) >= LIMITS.maxMembers) {
    throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  }
  try {
    const id = await createClaimedMember(c.env.DB, auth.userId, name, new Date().toISOString())
    if (id === 'has_member') throw new HttpError(409, 'already_linked', 'Sua conta já está ligada a uma pessoa')
    return c.json({ memberId: id }, 201)
  } catch (error) {
    if (isUniqueViolation(error)) {
      const detail = error instanceof Error ? error.message : ''
      if (/user_id/.test(detail)) throw new HttpError(409, 'already_linked', 'Sua conta já está ligada a uma pessoa')
      throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
    }
    throw error
  }
})
