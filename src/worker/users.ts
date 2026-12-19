import type { D1Database } from '@cloudflare/workers-types'
import { LEGACY_GROUP_ID } from '../shared/contract'
import { isUniqueViolation, nameKey } from './db'
import { randomToken, sha256Hex } from './crypto'

export type UserRow = {
  id: string
  email: string
  name: string
  avatar: string | null
  pix_key?: string | null
}

export type SessionUser = UserRow & { expires_at: number; google_photo: number; google_linked: number; onboarded_at: string | null }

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
      `SELECT u.id, u.email, u.name,
              u.avatar, u.pix_key, s.expires_at, (u.google_sub IS NOT NULL AND u.avatar_google IS NOT NULL) AS google_photo,
              (u.google_sub IS NOT NULL) AS google_linked, u.onboarded_at
       FROM sessions s JOIN users u ON u.id = s.user_id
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

export async function updateUserName(db: D1Database, userId: string, name: string): Promise<boolean> {
  try {
    await db.batch([
      db
        .prepare("UPDATE members SET name = ?1, name_key = CASE WHEN group_id = ?2 THEN ?3 ELSE group_id || ':' || ?3 END WHERE user_id = ?4 AND name = (SELECT name FROM users WHERE id = ?4)")
        .bind(name, LEGACY_GROUP_ID, nameKey(name), userId),
      db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, userId),
    ])
    return true
  } catch (error) {
    if (isUniqueViolation(error)) return false
    throw error
  }
}

export async function completeOnboarding(db: D1Database, userId: string, pixKey: string | null, nowIso: string): Promise<void> {
  await db.prepare('UPDATE users SET pix_key = ?, onboarded_at = COALESCE(onboarded_at, ?) WHERE id = ?').bind(pixKey, nowIso, userId).run()
}

export async function setUserPix(db: D1Database, userId: string, pixKey: string | null): Promise<void> {
  await db.prepare('UPDATE users SET pix_key = ? WHERE id = ?').bind(pixKey, userId).run()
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
    db.prepare('DELETE FROM feedback_log WHERE user_id = ?').bind(userId),
    db.prepare("UPDATE members SET name = 'Ex-participante ' || substr(id, 1, 4), name_key = 'ex-participante ' || substr(id, 1, 4), avatar = NULL, user_id = NULL, role = 'member' WHERE user_id = ?").bind(userId),
    db.prepare('UPDATE groups SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('UPDATE group_invites SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('UPDATE entries SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('UPDATE shopping_events SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('UPDATE shopping_lists SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('UPDATE shopping_items SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('UPDATE shopping_purchases SET created_by_user = NULL WHERE created_by_user = ?').bind(userId),
    db.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ])
}

export type AccountRow = UserRow & { google_photo: number; google_linked: number; onboarded_at: string | null }

export async function loadAccountRow(db: D1Database, userId: string): Promise<AccountRow | null> {
  return db
    .prepare(
      `SELECT u.id, u.email, u.name,
              u.avatar, u.pix_key, (u.google_sub IS NOT NULL AND u.avatar_google IS NOT NULL) AS google_photo,
              (u.google_sub IS NOT NULL) AS google_linked, u.onboarded_at
       FROM users u WHERE u.id = ?`,
    )
    .bind(userId)
    .first<AccountRow>()
}
