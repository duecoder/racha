import { SELF, env } from 'cloudflare:test'

export const DEFAULT_EMAIL = 'padrao-admin@example.com'
export const ADMIN_EMAIL = 'admin@example.com'
export const GROUP = 'g1'

const DATA_PATH = /^\/(?:state|export|presence|members|entries|shopping)(?:[/?]|$)/

let defaultCookie = ''

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function loginAs(email: string, name = 'Pessoa', ttlSeconds = 90 * 24 * 60 * 60): Promise<{ cookie: string; userId: string; token: string }> {
  const now = Math.floor(Date.now() / 1000)
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>()
  const userId = existing?.id ?? crypto.randomUUID()
  if (!existing) {
    await env.DB.prepare('INSERT INTO users (id, email, name, email_verified_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, email, name, new Date().toISOString(), new Date().toISOString())
      .run()
  }
  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
  await env.DB.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, now, now + ttlSeconds)
    .run()
  return { cookie: `racha_session=${token}`, userId, token }
}

export async function resetDb(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM shopping_purchases'),
    env.DB.prepare('DELETE FROM shopping_item_assignees'),
    env.DB.prepare('DELETE FROM shopping_items'),
    env.DB.prepare('DELETE FROM shopping_lists'),
    env.DB.prepare('DELETE FROM shopping_events'),
    env.DB.prepare('DELETE FROM entry_item_shares'),
    env.DB.prepare('DELETE FROM entry_items'),
    env.DB.prepare('DELETE FROM entry_receipts'),
    env.DB.prepare('DELETE FROM entry_shares'),
    env.DB.prepare('DELETE FROM entries'),
    env.DB.prepare('DELETE FROM members'),
    env.DB.prepare('DELETE FROM group_invites'),
    env.DB.prepare('DELETE FROM groups'),
    env.DB.prepare('DELETE FROM auth_attempts'),
    env.DB.prepare('DELETE FROM login_codes'),
    env.DB.prepare('DELETE FROM feedback_log'),
    env.DB.prepare('DELETE FROM sessions'),
    env.DB.prepare('DELETE FROM users'),
    env.DB.prepare('DELETE FROM avatar_photos'),
  ])
  await env.DB.prepare("INSERT INTO groups (id, name, created_at) VALUES (?, 'Racha', ?)").bind(GROUP, new Date().toISOString()).run()
  defaultCookie = (await loginAs(DEFAULT_EMAIL, 'Padrão')).cookie
}

export function api(path: string, init: RequestInit = {}, cookie: string | null = defaultCookie): Promise<Response> {
  const headers = new Headers(init.headers)
  if (cookie !== null) headers.set('Cookie', cookie)
  if (init.method && init.method !== 'GET' && !headers.has('X-Requested-With')) headers.set('X-Requested-With', 'racha')
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const scoped = DATA_PATH.test(path) ? `/groups/${GROUP}${path}` : path
  return SELF.fetch(`https://racha.test/api${scoped}`, { ...init, headers })
}

export function post(path: string, body: unknown, cookie?: string | null): Promise<Response> {
  return api(path, { method: 'POST', body: JSON.stringify(body) }, cookie)
}

export function put(path: string, body: unknown, cookie?: string | null): Promise<Response> {
  return api(path, { method: 'PUT', body: JSON.stringify(body) }, cookie)
}

export async function addMember(name: string): Promise<string> {
  const res = await post('/members', { name })
  return ((await res.json()) as { id: string }).id
}

export async function memberFor(email: string, name: string, groupId = GROUP, role = 'member'): Promise<{ id: string; cookie: string; userId: string }> {
  const session = await loginAs(email, name)
  const id = crypto.randomUUID()
  await env.DB.prepare('INSERT INTO members (id, name, name_key, created_at, user_id, group_id, role) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, name, groupId === 'praia' ? name.toLowerCase() : `${groupId}:${name.toLowerCase()}`, new Date().toISOString(), session.userId, groupId, role)
    .run()
  return { id, cookie: session.cookie, userId: session.userId }
}

export async function addGroup(id: string, name = id): Promise<void> {
  await env.DB.prepare('INSERT INTO groups (id, name, created_at) VALUES (?, ?, ?)').bind(id, name, new Date().toISOString()).run()
}

export async function inviteToken(groupId = GROUP): Promise<string> {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  await env.DB.prepare('INSERT INTO group_invites (id, group_id, token_hash, created_at) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), groupId, await sha256Hex(token), new Date().toISOString())
    .run()
  return token
}

export async function claim(input: { memberId: string } | { newName: string }, cookie: string, groupId = GROUP): Promise<Response> {
  return post(`/invites/${await inviteToken(groupId)}/join`, input, cookie)
}

export async function avatarOf(url: string | undefined): Promise<string | undefined> {
  if (!url) return undefined
  const res = await api(url.replace(/^\/api/, ''))
  if (!res.ok) throw new Error(`avatar ${res.status}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  return `data:${res.headers.get('Content-Type')};base64,${btoa(String.fromCharCode(...bytes))}`
}
