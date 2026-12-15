import type { D1Database } from '@cloudflare/workers-types'
import { isUniqueViolation, nameKey } from './db'
import { randomToken, sha256Hex } from './crypto'

export type UserRow = {
  id: string
  email: string
  name: string
  avatar: string | null
}

export type SessionUser = UserRow & { member_id: string | null; expires_at: number; google_photo: number }

export type LoginProfile = { email: string; name: string; avatarGoogle: string | null; googleSub: string | null }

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
         avatar = CASE WHEN avatar IS NULL AND avatar_google IS NULL THEN ?3 ELSE avatar END,
         avatar_google = COALESCE(?3, avatar_google) WHERE id = ?4`,
      )
      .bind(profile.googleSub, nowIso, profile.avatarGoogle, existing.id)
      .run()
    const fresh = await db.prepare('SELECT id, email, name, avatar FROM users WHERE id = ?').bind(existing.id).first<UserRow>()
    return fresh ?? existing
  }
  const user: UserRow = { id: crypto.randomUUID(), email: profile.email, name: profile.name, avatar: profile.avatarGoogle }
  try {
    await db
      .prepare('INSERT INTO users (id, email, name, avatar, avatar_google, google_sub, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(user.id, user.email, user.name, user.avatar, profile.avatarGoogle, profile.googleSub, nowIso, nowIso)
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
      `SELECT u.id, u.email, COALESCE(m.name, u.name) AS name, u.avatar, m.id AS member_id, s.expires_at,
              (u.google_sub IS NOT NULL AND u.avatar_google IS NOT NULL) AS google_photo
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
    if (result.meta.changes > 0) {
      await db
        .prepare(
          `UPDATE users SET avatar = (SELECT avatar FROM members WHERE id = ?2)
           WHERE id = ?1 AND (SELECT avatar FROM members WHERE id = ?2) IS NOT NULL
             AND (avatar IS NULL OR avatar IS avatar_google)`,
        )
        .bind(userId, memberId)
        .run()
      return 'ok'
    }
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

export async function updateUserName(db: D1Database, userId: string, name: string): Promise<boolean> {
  try {
    await db.batch([
      db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, userId),
      db.prepare('UPDATE members SET name = ?, name_key = ? WHERE user_id = ?').bind(name, nameKey(name), userId),
    ])
    return true
  } catch (error) {
    if (isUniqueViolation(error)) return false
    throw error
  }
}

export async function setUserAvatar(db: D1Database, userId: string, avatar: string | null): Promise<void> {
  const statements = [db.prepare('UPDATE users SET avatar = ? WHERE id = ?').bind(avatar, userId)]
  if (avatar === null) statements.push(db.prepare('UPDATE members SET avatar = NULL WHERE user_id = ?').bind(userId))
  await db.batch(statements)
}

export async function adoptGoogleAvatar(db: D1Database, userId: string): Promise<boolean> {
  const result = await db
    .prepare('UPDATE users SET avatar = avatar_google WHERE id = ? AND google_sub IS NOT NULL AND avatar_google IS NOT NULL')
    .bind(userId)
    .run()
  return result.meta.changes > 0
}

export async function deleteAccount(db: D1Database, userId: string, email: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM login_codes WHERE email = ?').bind(email),
    db.prepare("UPDATE members SET name = 'Ex-participante ' || substr(id, 1, 4), name_key = 'ex-participante ' || substr(id, 1, 4), avatar = NULL, user_id = NULL WHERE user_id = ?").bind(userId),
    db.prepare('UPDATE entries SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ])
}

export type AccountRow = UserRow & { member_id: string | null; google_photo: number }

export async function loadAccountRow(db: D1Database, userId: string): Promise<AccountRow | null> {
  return db
    .prepare(
      `SELECT u.id, u.email, u.name, u.avatar, m.id AS member_id,
              (u.google_sub IS NOT NULL AND u.avatar_google IS NOT NULL) AS google_photo
       FROM users u LEFT JOIN members m ON m.user_id = u.id WHERE u.id = ?`,
    )
    .bind(userId)
    .first<AccountRow>()
}
