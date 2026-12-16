import { SELF } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import app from '../../src/worker/index'
import { GROUP, loginAs, memberFor, resetDb } from './helpers'

beforeEach(resetDb)

const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH'])
const PUBLIC = [/^\/api\/auth\//, /^\/api\/admin\//]

const routes = app.routes
  .filter((route) => METHODS.has(route.method) && route.path.startsWith('/api/'))
  .map((route) => ({ method: route.method, path: route.path.replace(/:gid/g, GROUP).replace(/:[A-Za-z]+/g, 'x') }))

function call(method: string, path: string, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = { 'X-Requested-With': 'racha', 'Content-Type': 'application/json' }
  if (cookie) headers.Cookie = cookie
  const init: RequestInit = { method, headers }
  if (method !== 'GET') init.body = '{}'
  return SELF.fetch(`https://racha.test${path}`, init)
}

describe('route sweep', () => {
  it('finds a meaningful number of routes', () => {
    expect(routes.length).toBeGreaterThan(40)
  })

  it('answers 401 to every protected route without a session', async () => {
    const protectedRoutes = routes.filter((route) => !PUBLIC.some((pattern) => pattern.test(route.path)))
    const failures: string[] = []
    for (const route of protectedRoutes) {
      const res = await call(route.method, route.path)
      if (res.status !== 401) failures.push(`${route.method} ${route.path} -> ${res.status}`)
    }
    expect(failures).toEqual([])
  })

  it('refuses every admin key route without the key', async () => {
    const failures: string[] = []
    for (const route of routes.filter((item) => item.path.startsWith('/api/admin/'))) {
      const res = await call(route.method, route.path)
      if (![401, 404, 503].includes(res.status)) failures.push(`${route.method} ${route.path} -> ${res.status}`)
    }
    expect(failures).toEqual([])
  })

  it('hides every group route and the back-office from a logged in outsider', async () => {
    const outsider = await loginAs('fora@example.com', 'Fora')
    await memberFor('dentro@example.com', 'Dentro', GROUP, 'owner')
    const failures: string[] = []
    for (const route of routes.filter((item) => item.path.startsWith(`/api/groups/${GROUP}/`) || item.path.startsWith('/api/backoffice/'))) {
      const res = await call(route.method, route.path, outsider.cookie)
      if (res.status !== 404) failures.push(`${route.method} ${route.path} -> ${res.status}`)
    }
    expect(failures).toEqual([])
  })

  it('rejects mutations without the custom header or from another origin', async () => {
    const user = await loginAs('ana@example.com', 'Ana')
    const bare = await SELF.fetch('https://racha.test/api/me/feedback', { method: 'POST', headers: { Cookie: user.cookie, 'Content-Type': 'application/json' }, body: '{}' })
    expect(bare.status).toBe(403)
    const foreign = await SELF.fetch('https://racha.test/api/me/feedback', {
      method: 'POST',
      headers: { Cookie: user.cookie, 'Content-Type': 'application/json', 'X-Requested-With': 'racha', Origin: 'https://evil.example' },
      body: '{}',
    })
    expect(foreign.status).toBe(403)
  })
})
