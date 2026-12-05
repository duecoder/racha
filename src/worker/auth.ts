import { createMiddleware } from 'hono/factory'
import { LIMITS } from '../shared/contract'
import { clearFailures, clientId, readAttempt, recordFailure } from './attempts'
import type { Env } from './env'
import { HttpError } from './errors'

async function digest(value: string): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(value)
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

function tooManyAttempts(seconds: number): HttpError {
  const minutes = Math.ceil(seconds / 60)
  const wait = minutes >= 60 ? `${Math.ceil(minutes / 60)} h` : `${minutes} min`
  return new HttpError(429, 'too_many_attempts', `Muitas tentativas erradas. Tente de novo em ${wait}.`, seconds)
}

export const accessKey = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const expected = c.env.GROUP_KEY
  if (!expected || expected.length < LIMITS.keyMinLength) {
    console.error('GROUP_KEY ausente ou com menos de 6 caracteres; recusando todas as chamadas da API')
    throw new HttpError(503, 'not_configured', 'O servidor ainda não foi configurado')
  }
  const db = c.env.DB
  const client = await clientId(c.req.raw, expected)
  const now = Math.floor(Date.now() / 1000)
  const attempt = await readAttempt(db, client, now)
  if (attempt.lockedFor > 0) throw tooManyAttempts(attempt.lockedFor)
  const provided = c.req.header('X-Group-Key')
  const [a, b] = await Promise.all([digest(provided ?? ''), digest(expected)])
  if (!equalBytes(a, b)) {
    if (provided === undefined || provided === '') throw new HttpError(401, 'unauthorized', 'Código de acesso inválido')
    const lockedFor = await recordFailure(db, client, now)
    if (lockedFor > 0) throw tooManyAttempts(lockedFor)
    throw new HttpError(401, 'unauthorized', 'Código de acesso inválido')
  }
  if (attempt.tracked) await clearFailures(db, client)
  await next()
})

export const adminKey = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const expected = c.env.ADMIN_KEY
  if (!expected || expected.length < LIMITS.adminKeyMinLength) {
    console.error('ADMIN_KEY ausente ou com menos de 32 caracteres; recusando as chamadas de back-office')
    throw new HttpError(503, 'not_configured', 'O back-office não está configurado')
  }
  const db = c.env.DB
  const client = await clientId(c.req.raw, `admin:${expected}`)
  const now = Math.floor(Date.now() / 1000)
  const attempt = await readAttempt(db, client, now)
  if (attempt.lockedFor > 0) throw tooManyAttempts(attempt.lockedFor)
  const provided = c.req.header('X-Admin-Key') ?? ''
  const [a, b] = await Promise.all([digest(provided), digest(expected)])
  if (!equalBytes(a, b)) {
    const lockedFor = provided === '' ? 0 : await recordFailure(db, client, now)
    if (lockedFor > 0) throw tooManyAttempts(lockedFor)
    throw new HttpError(401, 'unauthorized', 'Chave de back-office inválida')
  }
  if (attempt.tracked) await clearFailures(db, client)
  await next()
})
