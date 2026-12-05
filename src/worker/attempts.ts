import type { D1Database } from '@cloudflare/workers-types'
import { LIMITS } from '../shared/contract'

type AttemptRow = { failures: number; locked_until: number }

export async function clientId(request: Request, secret: string): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const bytes = new TextEncoder().encode(`${secret}:${ip}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function readAttempt(
  db: D1Database,
  client: string,
  now: number,
): Promise<{ tracked: boolean; lockedFor: number }> {
  const row = await db
    .prepare('SELECT locked_until FROM auth_attempts WHERE client = ?1')
    .bind(client)
    .first<{ locked_until: number }>()
  if (!row) return { tracked: false, lockedFor: 0 }
  return { tracked: true, lockedFor: Math.max(0, row.locked_until - now) }
}

export async function recordFailure(db: D1Database, client: string, now: number): Promise<number> {
  const lock = LIMITS.authLockoutSeconds
  const max = LIMITS.authMaxFailures
  const expired = '(window_start <= ?2 OR (locked_until > 0 AND locked_until <= ?3))'
  const next = `(CASE WHEN ${expired} THEN 1 ELSE failures + 1 END)`
  const row = await db
    .prepare(
      `INSERT INTO auth_attempts (client, failures, window_start, locked_until)
       VALUES (?1, 1, ?3, CASE WHEN 1 >= ?5 THEN ?3 + ?4 ELSE 0 END)
       ON CONFLICT (client) DO UPDATE SET
         locked_until = CASE WHEN ${next} >= ?5 THEN ?3 + ?4 ELSE 0 END,
         window_start = CASE WHEN ${expired} THEN ?3 ELSE window_start END,
         failures = ${next}
       RETURNING failures, locked_until`,
    )
    .bind(client, now - lock, now, lock, max)
    .first<AttemptRow>()
  await db.prepare('DELETE FROM auth_attempts WHERE window_start <= ?1 AND locked_until <= ?2').bind(now - lock, now).run()
  const until = row?.locked_until ?? 0
  return until > now ? until - now : 0
}

export async function clearFailures(db: D1Database, client: string): Promise<void> {
  await db.prepare('DELETE FROM auth_attempts WHERE client = ?1').bind(client).run()
}

export type AttemptSummary = { client: string; failures: number; lockedFor: number }

export async function listAttempts(db: D1Database, now: number): Promise<AttemptSummary[]> {
  const { results } = await db
    .prepare('SELECT client, failures, locked_until FROM auth_attempts ORDER BY locked_until DESC, client')
    .all<{ client: string; failures: number; locked_until: number }>()
  return results.map((row) => ({
    client: row.client.slice(0, 8),
    failures: row.failures,
    lockedFor: Math.max(0, row.locked_until - now),
  }))
}

export async function releaseAttempts(db: D1Database, prefix: string | null): Promise<number> {
  const result =
    prefix === null
      ? await db.prepare('DELETE FROM auth_attempts').run()
      : await db.prepare('DELETE FROM auth_attempts WHERE client LIKE ?1 || \'%\'').bind(prefix).run()
  return result.meta.changes
}
