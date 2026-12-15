import type { D1Database } from '@cloudflare/workers-types'
import { isUniqueViolation, nameKey } from './db'
import { randomToken, sha256Hex } from './crypto'

export type UserRow = {
  id: string
  email: string
  name: string
  avatar: string | null
}

export type SessionUser = UserRow & { member_id: string | null; expires_at: number }

export type LoginProfile = { email: string; name: string; avatar: string | null; googleSub: string | null }

export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? ''
  const words = local
    .replace(/[._+-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
  return (words.join(' ') || 'Pessoa').slice(0, 40)
}

async function findLoginUser(db: D1Database, profile: LoginProfile): Promise<UserRow | null> {
  if (profile.googleSub) {
    const bySub = await db
      .prepare('SELECT id, email, name, avatar FROM users WHERE google_sub = ?')
      .bind(profile.googleSub)
      .first<UserRow>()
    if (bySub) return bySub
  }
  return db.prepare('SELECT id, email, name, avatar FROM users WHERE email = ?').bind(profile.email).first<UserRow>()
}

export async function loginUser(db: D1Database, profile: LoginProfile, nowIso: string): Promise<UserRow> {
  const existing = await findLoginUser(db, profile)
  if (existing) {
    await db
      .prepare(
        `UPDATE users SET google_sub = COALESCE(google_sub, ?1), email_verified_at = COALESCE(email_verified_at, ?2),
         avatar = COALESCE(avatar, ?3) WHERE id = ?4`,
      )
      .bind(profile.googleSub, nowIso, profile.avatar, existing.id)
      .run()
    return { ...existing, avatar: existing.avatar ?? profile.avatar }
  }
  const user: UserRow = { id: crypto.randomUUID(), email: profile.email, name: profile.name, avatar: profile.avatar }
  try {
    await db
      .prepare('INSERT INTO users (id, email, name, avatar, google_sub, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(user.id, user.email, user.name, user.avatar, profile.googleSub, nowIso, nowIso)
      .run()
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const raced = await findLoginUser(db, profile)
    if (raced) return raced
    throw error
  }
  return user
}

export async function createSession(db: D1Database, userId: string, now: number, ttl: number): Promise<string> {
  const token = randomToken(32)
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256Hex(token), userId, now, now + ttl),
  ])
  return token
}

export async function findSessionUser(db: D1Database, token: string, now: number): Promise<SessionUser | null> {
  return db
    .prepare(
      `SELECT u.id, u.email, u.name, u.avatar, m.id AS member_id, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN members m ON m.user_id = u.id
       WHERE s.id = ?1 AND s.expires_at > ?2`,
    )
    .bind(await sha256Hex(token), now)
    .first<SessionUser>()
}

export async function renewSession(db: D1Database, token: string, expiresAt: number): Promise<void> {
  await db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(expiresAt, await sha256Hex(token)).run()
}

export async function deleteSession(db: D1Database, token: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256Hex(token)).run()
}

export async function countUsers(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
  return row?.n ?? 0
}

export type ClaimResult = 'ok' | 'missing' | 'taken' | 'has_member'

export async function claimMember(db: D1Database, userId: string, memberId: string): Promise<ClaimResult> {
  try {
    const result = await db
      .prepare(
        `UPDATE members SET user_id = ?1 WHERE id = ?2 AND user_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM members WHERE user_id = ?1)`,
      )
      .bind(userId, memberId)
      .run()
    if (result.meta.changes > 0) return 'ok'
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    return 'has_member'
  }
  const row = await db.prepare('SELECT user_id FROM members WHERE id = ?').bind(memberId).first<{ user_id: string | null }>()
  if (!row) return 'missing'
  return row.user_id === null ? 'has_member' : 'taken'
}

export async function createClaimedMember(db: D1Database, userId: string, name: string, nowIso: string): Promise<string | 'has_member'> {
  const id = crypto.randomUUID()
  const result = await db
    .prepare(
      `INSERT INTO members (id, name, name_key, created_at, user_id)
       SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM members WHERE user_id = ?5)`,
    )
    .bind(id, name, nameKey(name), nowIso, userId)
    .run()
  return result.meta.changes > 0 ? id : 'has_member'
}
