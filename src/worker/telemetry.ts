import type { D1Database } from '@cloudflare/workers-types'
import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { normalizeRoute } from '../shared/ops'
import type { OpsRow } from '../shared/ops'

const BUCKET = 300
const KEEP_SECONDS = 35 * 24 * 60 * 60

export async function recordRequest(db: D1Database, now: number, route: string, status: number, ms: number): Promise<void> {
  const bucket = Math.floor(now / BUCKET) * BUCKET
  await db
    .prepare(
      `INSERT INTO request_stats (bucket, route, status, count, total_ms, max_ms) VALUES (?1, ?2, ?3, 1, ?4, ?4)
       ON CONFLICT (bucket, route, status) DO UPDATE SET count = count + 1, total_ms = total_ms + ?4, max_ms = MAX(max_ms, ?4)`,
    )
    .bind(bucket, route, status, ms)
    .run()
  if (Math.random() < 0.01) await db.prepare('DELETE FROM request_stats WHERE bucket < ?').bind(now - KEEP_SECONDS).run()
}

function defer(c: Context, task: Promise<unknown>): void {
  const settled = task.catch(() => undefined)
  try {
    c.executionCtx.waitUntil(settled)
  } catch {
    void settled
  }
}

export const telemetry = createMiddleware<{ Bindings: { DB: D1Database } }>(async (c, next) => {
  const started = Date.now()
  await next()
  const path = new URL(c.req.url).pathname
  if (path.startsWith('/api/backoffice')) return
  const now = Date.now()
  defer(c, recordRequest(c.env.DB, Math.floor(now / 1000), normalizeRoute(path), c.res.status, now - started))
})

export async function loadOwnRows(db: D1Database, start: number, end: number): Promise<OpsRow[]> {
  const { results } = await db
    .prepare(
      `SELECT bucket AS t,
        SUM(count) AS requests,
        SUM(CASE WHEN status >= 500 THEN count ELSE 0 END) AS serverErrors,
        SUM(CASE WHEN status >= 400 AND status < 500 THEN count ELSE 0 END) AS clientErrors,
        SUM(CASE WHEN status = 401 AND route LIKE '/api/auth/%' THEN count ELSE 0 END) AS authFailures,
        SUM(CASE WHEN status = 429 THEN count ELSE 0 END) AS limited,
        SUM(total_ms) AS totalMs
       FROM request_stats WHERE bucket >= ?1 AND bucket < ?2 GROUP BY bucket ORDER BY bucket`,
    )
    .bind(start, end)
    .all<OpsRow>()
  return results
}

export type RouteStat = { route: string; requests: number; errors: number; avgMs: number; maxMs: number }

export async function loadRouteStats(db: D1Database, start: number, end: number): Promise<RouteStat[]> {
  const { results } = await db
    .prepare(
      `SELECT route, SUM(count) AS requests, SUM(CASE WHEN status >= 500 THEN count ELSE 0 END) AS errors,
        SUM(total_ms) AS totalMs, MAX(max_ms) AS maxMs
       FROM request_stats WHERE bucket >= ?1 AND bucket < ?2 GROUP BY route ORDER BY requests DESC LIMIT 12`,
    )
    .bind(start, end)
    .all<{ route: string; requests: number; errors: number; totalMs: number; maxMs: number }>()
  return results.map((row) => ({ route: row.route, requests: row.requests, errors: row.errors, avgMs: Math.round(row.totalMs / Math.max(1, row.requests)), maxMs: row.maxMs }))
}

export async function loadStatusSplit(db: D1Database, start: number, end: number): Promise<{ ok: number; redirect: number; clientError: number; serverError: number }> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status < 300 THEN count ELSE 0 END), 0) AS ok,
        COALESCE(SUM(CASE WHEN status >= 300 AND status < 400 THEN count ELSE 0 END), 0) AS redirect,
        COALESCE(SUM(CASE WHEN status >= 400 AND status < 500 THEN count ELSE 0 END), 0) AS clientError,
        COALESCE(SUM(CASE WHEN status >= 500 THEN count ELSE 0 END), 0) AS serverError
       FROM request_stats WHERE bucket >= ?1 AND bucket < ?2`,
    )
    .bind(start, end)
    .first<{ ok: number; redirect: number; clientError: number; serverError: number }>()
  return row ?? { ok: 0, redirect: 0, clientError: 0, serverError: 0 }
}

export async function firstRecorded(db: D1Database): Promise<number | null> {
  const row = await db.prepare('SELECT MIN(bucket) AS t FROM request_stats').first<{ t: number | null }>()
  return row?.t ?? null
}
