import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import type { Context } from 'hono'
import type { ZodType } from 'zod'
import { LIMITS } from '../shared/contract'
import type { Account, MeResponse } from '../shared/contract'
import { normalizePixKey } from '../shared/pix'
import { avatarUrl, googleOwner, syncPhotos } from './avatars'
import { clearFailures, clientId, readAttempt, recordFailure } from './attempts'
import { tooManyAttempts } from './auth'
import { equalBytes, hmacHex, randomDigits } from './crypto'
import { HttpError } from './errors'
import { fetchGoogleFullPhoto, fetchGooglePhoto, verifyGoogleToken } from './google'
import { parseAdminEmails } from './permissions'
import { services } from './services'
import { avatarSchema, feedbackSchema, onboardingSchema, googleSchema, otpRequestSchema, otpVerifySchema, pixSchema, profileSchema } from './schemas'
import { cleanName } from './validate'
import { authOf, clearSessionCookie, requireAuth, sessionToken, writeSessionCookie } from './session'
import type { AppEnv } from './session'
import {
  createSession,
  deleteAccount,
  deleteSession,
  loadAccountRow,
  loginUser,
  nameFromEmail,
  setUserAvatar,
  setUserPix,
  updateUserName,
  adoptGoogleAvatar,
  completeOnboarding,
} from './users'
import type { AccountRow, UserRow } from './users'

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

type AccountSource = { id: string; email: string; name: string; avatar: string | null; pix_key?: string | null; googlePhoto: boolean; googleLinked: boolean; onboarded: boolean }

async function accountFrom(c: Context<AppEnv>, user: AccountSource): Promise<Account> {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    ...(user.avatar ? { avatar: await avatarUrl('users', user.id, user.avatar) } : {}),
    ...(user.pix_key ? { pixKey: user.pix_key } : {}),
    isAdmin: parseAdminEmails(c.env.ADMIN_EMAILS).has(user.email.toLowerCase()),
    googlePhoto: user.googlePhoto,
    googleLinked: user.googleLinked,
    onboarded: user.onboarded,
  }
}

function accountSource(row: AccountRow): AccountSource {
  return { ...row, googlePhoto: row.google_photo === 1, googleLinked: row.google_linked === 1, onboarded: row.onboarded_at !== null }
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
    user: row ? await accountFrom(c, accountSource(row)) : null,
    googleClientId: googleClientId(c),
  }
  return c.json(body)
}

export const authRoutes = new Hono<AppEnv>()

authRoutes.get('/me', async (c) => {
  const auth = c.get('auth')
  const user: Account | null = auth ? await accountFrom(c, { ...auth, id: auth.userId, pix_key: auth.pixKey }) : null
  const body: MeResponse = { user, googleClientId: googleClientId(c) }
  return c.json(body)
})

authRoutes.post('/google', json(googleSchema), async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID
  if (!clientId) throw new HttpError(503, 'not_configured', 'O login com Google ainda não foi configurado')
  const now = Math.floor(Date.now() / 1000)
  const profile = await verifyGoogleToken(c.req.valid('json').credential, clientId, now)
  const photo = await fetchGooglePhoto(profile.picture)
  const full = photo ? await fetchGoogleFullPhoto(profile.picture) : null
  const user = await loginUser(
    c.env.DB,
    {
      email: profile.email,
      name: (profile.name?.trim() || nameFromEmail(profile.email)).slice(0, LIMITS.nameMax),
      avatarGoogle: photo,
      googleSub: profile.sub,
    },
    new Date().toISOString(),
  )
  if (photo) await syncPhotos(c.env.DB, googleOwner(user.id), { image: photo, full })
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
    await mailer.sendLoginCode(email, code, LIMITS.otpTtlSeconds / 60, new URL(c.req.url).origin)
  } catch (error) {
    await db.prepare('DELETE FROM login_codes WHERE id = ?').bind(id).run()
    console.error('Falha ao enviar o código por e-mail:', error instanceof Error ? error.message : String(error))
    throw new HttpError(503, 'mail_failed', 'Não foi possível enviar o e-mail agora. Tente de novo.')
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

meRoutes.post('/onboarding', json(onboardingSchema), async (c) => {
  const auth = authOf(c)
  const body = c.req.valid('json')
  const name = cleanName(body.name)
  const raw = body.pixKey?.trim() ?? ''
  const pix = raw === '' ? null : normalizePixKey(raw)
  if (raw !== '' && !pix) throw new HttpError(422, 'invalid_pix', 'Chave Pix inválida. Use CPF, CNPJ, celular, e-mail ou chave aleatória')
  if (!(await updateUserName(c.env.DB, auth.userId, name))) {
    throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
  }
  await completeOnboarding(c.env.DB, auth.userId, pix?.key ?? null, new Date().toISOString())
  return c.body(null, 204)
})

meRoutes.put('/pix', json(pixSchema), async (c) => {
  const raw = c.req.valid('json').pixKey
  if (raw === null || raw.trim() === '') {
    await setUserPix(c.env.DB, authOf(c).userId, null)
    return c.json({ pixKey: null })
  }
  const normalized = normalizePixKey(raw)
  if (!normalized) throw new HttpError(422, 'invalid_pix', 'Chave Pix inválida. Use CPF, CNPJ, celular, e-mail ou chave aleatória')
  await setUserPix(c.env.DB, authOf(c).userId, normalized.key)
  return c.json({ pixKey: normalized.key })
})

meRoutes.put('/avatar', json(avatarSchema), async (c) => {
  await setUserAvatar(c.env.DB, authOf(c).userId, c.req.valid('json').image)
  await syncPhotos(c.env.DB, authOf(c).userId, c.req.valid('json'))
  return c.body(null, 204)
})

meRoutes.post('/feedback', json(feedbackSchema), async (c) => {
  const auth = authOf(c)
  const message = c.req.valid('json').message.trim()
  if (message.length < LIMITS.feedbackMin || message.length > LIMITS.feedbackMax) {
    throw new HttpError(422, 'invalid_feedback', `A mensagem deve ter de ${LIMITS.feedbackMin} a ${LIMITS.feedbackMax} caracteres`)
  }
  const to = [...parseAdminEmails(c.env.ADMIN_EMAILS)]
  if (to.length === 0) throw new HttpError(503, 'not_configured', 'O envio de feedback ainda não foi configurado')
  const now = Math.floor(Date.now() / 1000)
  const recent = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM feedback_log WHERE user_id = ? AND created_at > ?')
    .bind(auth.userId, now - 3600)
    .first<{ n: number }>()
  if ((recent?.n ?? 0) >= LIMITS.feedbackPerHour) {
    throw new HttpError(429, 'too_many_requests', 'Você já enviou alguns feedbacks agora há pouco. Tente de novo mais tarde.', 3600)
  }
  const account = await loadAccountRow(c.env.DB, auth.userId)
  const mailer = services.mailer(c.env)
  try {
    await mailer.sendFeedback(to, {
      name: account?.name ?? auth.email,
      email: auth.email,
      message,
      userAgent: c.req.header('User-Agent') ?? '',
    }, new URL(c.req.url).origin)
  } catch (error) {
    if (error instanceof HttpError) throw error
    console.error('feedback email failed:', error instanceof Error ? error.message : error)
    throw new HttpError(503, 'mail_failed', 'Não foi possível enviar agora. Tente de novo em instantes.')
  }
  await c.env.DB.prepare('INSERT INTO feedback_log (id, user_id, created_at) VALUES (?, ?, ?)').bind(crypto.randomUUID(), auth.userId, now).run()
  return c.body(null, 204)
})

meRoutes.delete('/avatar', async (c) => {
  await setUserAvatar(c.env.DB, authOf(c).userId, null)
  await syncPhotos(c.env.DB)
  return c.body(null, 204)
})

meRoutes.post('/avatar/google', async (c) => {
  if (!(await adoptGoogleAvatar(c.env.DB, authOf(c).userId))) {
    throw new HttpError(404, 'not_found', 'Sua conta não tem uma foto do Google')
  }
  await syncPhotos(c.env.DB)
  return c.body(null, 204)
})

meRoutes.delete('/', async (c) => {
  const auth = authOf(c)
  await deleteAccount(c.env.DB, auth.userId, auth.email)
  await syncPhotos(c.env.DB)
  clearSessionCookie(c)
  return c.body(null, 204)
})
