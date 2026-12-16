import { createMiddleware } from 'hono/factory'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import { LIMITS } from '../shared/contract'
import type { Env } from './env'
import { HttpError } from './errors'
import { parseAdminEmails } from './permissions'
import type { Viewer } from './permissions'
import { findSessionUser, renewSession } from './users'

export const SESSION_COOKIE = 'racha_session'

export type Auth = { userId: string; isAdmin: boolean; email: string; name: string; avatar: string | null; pixKey: string | null; googlePhoto: boolean; googleLinked: boolean; onboarded: boolean }

export type GroupCtx = {
  group: { id: string; name: string; currency: string; archived: boolean }
  viewer: Viewer
  isOwner: boolean
}

export type AppEnv = { Bindings: Env; Variables: { auth: Auth | null; ctx: GroupCtx } }

function secure(c: Context): boolean {
  return new URL(c.req.url).protocol === 'https:'
}

export function writeSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: secure(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: LIMITS.sessionTtlSeconds,
  })
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: secure(c) })
}

export function sessionToken(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE)
}

export const csrf = createMiddleware<AppEnv>(async (c, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next()
  const origin = c.req.header('Origin')
  const sameOrigin = origin === undefined || origin === new URL(c.req.url).origin
  if (!c.req.header('X-Requested-With') || !sameOrigin) {
    throw new HttpError(403, 'forbidden_origin', 'Requisição não autorizada')
  }
  await next()
})

export const loadAuth = createMiddleware<AppEnv>(async (c, next) => {
  c.set('auth', null)
  const token = sessionToken(c)
  if (token) {
    const now = Math.floor(Date.now() / 1000)
    const row = await findSessionUser(c.env.DB, token, now)
    if (row) {
      c.set('auth', {
        userId: row.id,
        email: row.email,
        name: row.name,
        avatar: row.avatar,
        pixKey: row.pix_key ?? null,
        googlePhoto: row.google_photo === 1,
        googleLinked: row.google_linked === 1,
        onboarded: row.onboarded_at !== null,
        isAdmin: parseAdminEmails(c.env.ADMIN_EMAILS).has(row.email.toLowerCase()),
      })
      if (row.expires_at - now < LIMITS.sessionRenewSeconds) {
        await renewSession(c.env.DB, token, now + LIMITS.sessionTtlSeconds)
        writeSessionCookie(c, token)
      }
    } else {
      clearSessionCookie(c)
    }
  }
  await next()
})

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('auth')) throw new HttpError(401, 'unauthorized', 'Entre na sua conta para continuar')
  await next()
})

export function authOf(c: Context<AppEnv>): Auth {
  const auth = c.get('auth')
  if (!auth) throw new HttpError(401, 'unauthorized', 'Entre na sua conta para continuar')
  return auth
}

export function ctxOf(c: Context<AppEnv>): GroupCtx {
  return c.get('ctx')
}

export function viewerOf(c: Context<AppEnv>): Viewer {
  return c.get('ctx').viewer
}
