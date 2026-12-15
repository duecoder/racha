import { createMiddleware } from 'hono/factory'
import { LIMITS } from '../shared/contract'
import { clearFailures, clientId, readAttempt, recordFailure } from './attempts'
import { digest, equalBytes } from './crypto'
import type { Env } from './env'
import { HttpError } from './errors'

export function tooManyAttempts(seconds: number): HttpError {
  const minutes = Math.ceil(seconds / 60)
  const wait = minutes >= 60 ? `${Math.ceil(minutes / 60)} h` : `${minutes} min`
  return new HttpError(429, 'too_many_attempts', `Muitas tentativas erradas. Tente de novo em ${wait}.`, seconds)
}

function parseAdminKeys(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key.length >= LIMITS.adminKeyMinLength)
}

export const adminKey = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const keys = parseAdminKeys(c.env.ADMIN_KEY)
  if (keys.length === 0) {
    console.error('ADMIN_KEY ausente ou sem nenhuma chave com 32 caracteres ou mais; recusando as chamadas de back-office')
    throw new HttpError(503, 'not_configured', 'O back-office não está configurado')
  }
  const db = c.env.DB
  const client = await clientId(c.req.raw, `admin:${keys.join(',')}`)
  const now = Math.floor(Date.now() / 1000)
  const attempt = await readAttempt(db, client, now)
  if (attempt.lockedFor > 0) throw tooManyAttempts(attempt.lockedFor)
  const provided = c.req.header('X-Admin-Key') ?? ''
  const [given, ...known] = await Promise.all([provided, ...keys].map(digest))
  const matched = known.reduce((found, key) => equalBytes(given!, key) || found, false)
  if (!matched) {
    const lockedFor = provided === '' ? 0 : await recordFailure(db, client, now)
    if (lockedFor > 0) throw tooManyAttempts(lockedFor)
    throw new HttpError(401, 'unauthorized', 'Chave de back-office inválida')
  }
  if (attempt.tracked) await clearFailures(db, client)
  await next()
})
