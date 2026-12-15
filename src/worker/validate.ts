import { zValidator } from '@hono/zod-validator'
import type { ZodType } from 'zod'
import { LIMITS } from '../shared/contract'
import { HttpError } from './errors'

export function json<T extends ZodType>(schema: T) {
  return zValidator('json', schema, (result) => {
    if (!result.success) {
      const issue = result.error.issues[0]
      const path = issue?.path.join('.') ?? ''
      const detail = path ? `${path}: ${issue?.message}` : (issue?.message ?? 'dados inválidos')
      throw new HttpError(400, 'invalid_request', `Dados inválidos (${detail})`)
    }
  })
}

export function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > LIMITS.nameMax) {
    throw new HttpError(422, 'invalid_name', `O nome deve ter de 1 a ${LIMITS.nameMax} caracteres`)
  }
  return name
}
