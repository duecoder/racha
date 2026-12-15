import { SELF, env } from 'cloudflare:test'

export const KEY = 'chave-de-teste'

export async function resetDb(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM entry_item_shares'),
    env.DB.prepare('DELETE FROM entry_items'),
    env.DB.prepare('DELETE FROM entry_receipts'),
    env.DB.prepare('DELETE FROM entry_shares'),
    env.DB.prepare('DELETE FROM entries'),
    env.DB.prepare('DELETE FROM members'),
    env.DB.prepare('DELETE FROM auth_attempts'),
  ])
}

export function api(path: string, init: RequestInit = {}, key: string | null = KEY): Promise<Response> {
  const headers = new Headers(init.headers)
  if (key !== null) headers.set('X-Group-Key', key)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return SELF.fetch(`https://racha.test/api${path}`, { ...init, headers })
}

export function post(path: string, body: unknown): Promise<Response> {
  return api(path, { method: 'POST', body: JSON.stringify(body) })
}

export function put(path: string, body: unknown): Promise<Response> {
  return api(path, { method: 'PUT', body: JSON.stringify(body) })
}

export async function addMember(name: string): Promise<string> {
  const res = await post('/members', { name })
  return ((await res.json()) as { id: string }).id
}
