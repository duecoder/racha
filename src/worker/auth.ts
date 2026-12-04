import { createMiddleware } from 'hono/factory'
import { LIMITS } from '../shared/contract'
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

export const accessKey = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const expected = c.env.GROUP_KEY
  if (!expected || expected.length < LIMITS.keyMinLength) {
    console.error('GROUP_KEY ausente ou com menos de 6 caracteres; recusando todas as chamadas da API')
    throw new HttpError(503, 'not_configured', 'O servidor ainda não foi configurado')
  }
  const provided = c.req.header('X-Group-Key') ?? ''
  const [a, b] = await Promise.all([digest(provided), digest(expected)])
  if (!equalBytes(a, b)) {
    throw new HttpError(401, 'unauthorized', 'Código de acesso inválido')
  }
  await next()
})
