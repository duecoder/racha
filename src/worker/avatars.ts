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

export async function memberOwner(db: D1Database, memberId: string): Promise<string> {
  const row = await db.prepare('SELECT user_id FROM members WHERE id = ?').bind(memberId).first<{ user_id: string | null }>()
  return row?.user_id ?? memberId
}

export function googleOwner(userId: string): string {
  return `google:${userId}`
}

export async function syncPhotos(db: D1Database, owner?: string, upload?: { image: string; full?: string | null }): Promise<void> {
  const statements = []
  if (owner && upload?.full) {
    statements.push(db.prepare('INSERT OR REPLACE INTO avatar_photos (owner, thumb, image) VALUES (?, ?, ?)').bind(owner, upload.image, upload.full))
  }
  statements.push(
    db.prepare(
      `DELETE FROM avatar_photos WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = owner AND avatar = thumb)
         AND NOT EXISTS (SELECT 1 FROM users WHERE 'google:' || id = owner AND avatar_google = thumb)
         AND NOT EXISTS (SELECT 1 FROM members WHERE id = owner AND avatar = thumb AND user_id IS NULL)
         AND NOT EXISTS (SELECT 1 FROM groups WHERE id = owner AND avatar = thumb)`,
    ),
  )
  await db.batch(statements)
}

async function findPhoto(db: D1Database, kind: AvatarKind, id: string, thumb: string): Promise<string | null> {
  const owner = kind === 'members' ? await memberOwner(db, id) : id
  const row = await db
    .prepare('SELECT image FROM avatar_photos WHERE owner IN (?, ?) AND thumb = ? LIMIT 1')
    .bind(owner, googleOwner(owner), thumb)
    .first<{ image: string }>()
  return row?.image ?? null
}

export const avatarRoutes = new Hono<AppEnv>()

avatarRoutes.get('/:kind{users|members|groups}/:id', async (c) => {
  const kind = c.req.param('kind') as AvatarKind
  const id = c.req.param('id')
  const image = await findAvatar(c.env.DB, kind, id)
  const version = image && DATA_URL.test(image) ? await versionOf(image) : null
  if (!image || !version || version !== c.req.query('v')) throw new HttpError(404, 'not_found', 'Foto não encontrada')
  const wantsFull = c.req.query('full') === '1'
  const full = wantsFull ? await findPhoto(c.env.DB, kind, id, image) : null
  const match = DATA_URL.exec(full ?? image)!
  const bytes = Uint8Array.from(atob(match[2]!), (char) => char.charCodeAt(0))
  const cache = wantsFull && !full ? 'private, max-age=3600' : 'private, max-age=31536000, immutable'
  return c.body(bytes, 200, { 'Content-Type': match[1]!, 'Cache-Control': cache })
})
