import type { D1Database } from '@cloudflare/workers-types'
import { Hono } from 'hono'
import { sha256Hex } from './crypto'
import { HttpError } from './errors'
import type { AppEnv } from './session'

export type AvatarKind = 'users' | 'members' | 'groups'

const QUERIES: Record<AvatarKind, string> = {
  users: 'SELECT avatar FROM users WHERE id = ?',
  members: 'SELECT COALESCE(u.avatar, m.avatar) AS avatar FROM members m LEFT JOIN users u ON u.id = m.user_id WHERE m.id = ?',
  groups: 'SELECT avatar FROM groups WHERE id = ?',
}

const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/

async function versionOf(image: string): Promise<string> {
  return (await sha256Hex(image)).slice(0, 32)
}

export async function avatarUrl(kind: AvatarKind, id: string, image: string): Promise<string> {
  if (!DATA_URL.test(image)) return image
  return `/api/avatars/${kind}/${encodeURIComponent(id)}?v=${await versionOf(image)}`
}

export function linkAvatars<T extends { id: string; avatar?: string }>(kind: AvatarKind, rows: T[]): Promise<T[]> {
  return Promise.all(rows.map(async (row) => (row.avatar ? { ...row, avatar: await avatarUrl(kind, row.id, row.avatar) } : row)))
}

async function findAvatar(db: D1Database, kind: AvatarKind, id: string): Promise<string | null> {
  return (await db.prepare(QUERIES[kind]).bind(id).first<{ avatar: string | null }>())?.avatar ?? null
}

export const avatarRoutes = new Hono<AppEnv>()

avatarRoutes.get('/:kind{users|members|groups}/:id', async (c) => {
  const image = await findAvatar(c.env.DB, c.req.param('kind') as AvatarKind, c.req.param('id'))
  const match = image ? DATA_URL.exec(image) : null
  if (!image || !match || (await versionOf(image)) !== c.req.query('v')) throw new HttpError(404, 'not_found', 'Foto não encontrada')
  const bytes = Uint8Array.from(atob(match[2]!), (char) => char.charCodeAt(0))
  return c.body(bytes, 200, { 'Content-Type': match[1]!, 'Cache-Control': 'private, max-age=31536000, immutable' })
})
