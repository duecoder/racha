import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { SCENARIOS } from '../../src/shared/scenarios'
import { addMember, api, resetDb } from './helpers'

const ADMIN = 'chave-admin-de-teste-com-32-caracteres'

function admin(path: string, init: RequestInit = {}, key: string | null = ADMIN): Promise<Response> {
  const headers = new Headers(init.headers)
  if (key !== null) headers.set('X-Admin-Key', key)
  return api(`/admin${path}?group=g1`, { ...init, headers }, null)
}

type SeedResult = { ok: boolean; actual: unknown[]; expected: unknown[]; otherData: boolean; scenario: { id: string } }
type State = { members: { name: string }[]; entries: unknown[]; settlements: unknown[] }

beforeEach(resetDb)

describe('seed scenarios', () => {
  it('lists the scenarios', async () => {
    const body = (await (await admin('/seed')).json()) as { scenarios: { id: string }[] }
    expect(body.scenarios.map((item) => item.id)).toEqual(SCENARIOS.map((item) => item.id))
  })

  for (const scenario of SCENARIOS) {
    it(`loads "${scenario.id}" and the real API settles as expected`, async () => {
      const res = await admin(`/seed/${scenario.id}`, { method: 'PUT' })
      expect(res.status).toBe(200)
      const result = (await res.json()) as SeedResult
      expect(result.ok).toBe(true)
      expect(result.actual).toEqual(scenario.expected)
      expect(result.otherData).toBe(false)
      const state = (await (await api('/state')).json()) as State
      expect(state.members.every((member) => member.name.endsWith(' (teste)'))).toBe(true)
    })
  }

  it('replaces the previous scenario and clears everything it created', async () => {
    await admin('/seed/basico', { method: 'PUT' })
    await admin('/seed/disputa', { method: 'PUT' })
    let state = (await (await api('/state')).json()) as State
    expect(state.members).toHaveLength(4)
    const removed = (await (await admin('/seed', { method: 'DELETE' })).json()) as { removed: { members: number; entries: number } }
    expect(removed.removed).toEqual({ members: 4, entries: 2 })
    state = (await (await api('/state')).json()) as State
    expect(state.members).toEqual([])
    expect(state.entries).toEqual([])
    expect((await (await admin('/seed', { method: 'DELETE' })).json()) as unknown).toEqual({ removed: { members: 0, entries: 0 } })
  })

  it('keeps real data untouched and warns when it is mixed in', async () => {
    const real = await addMember('Maria')
    const result = (await (await admin('/seed/basico', { method: 'PUT' })).json()) as SeedResult
    expect(result.otherData).toBe(true)
    await admin('/seed', { method: 'DELETE' })
    const state = (await (await api('/state')).json()) as State
    expect(state.members.map((member) => member.name)).toEqual(['Maria'])
    expect(real).toBeTruthy()
  })

  it('wipes every member and entry with /seed/all', async () => {
    await addMember('Maria')
    await admin('/seed/basico', { method: 'PUT' })
    const removed = (await (await admin('/seed/all', { method: 'DELETE' })).json()) as { removed: { members: number; entries: number } }
    expect(removed.removed).toEqual({ members: 4, entries: 2 })
    const state = (await (await api('/state')).json()) as State
    expect(state.members).toEqual([])
    expect(state.entries).toEqual([])
    expect((await admin('/seed/all', { method: 'DELETE' }, null)).status).toBe(401)
  })

  it('rejects unknown scenarios and unauthenticated calls', async () => {
    expect((await admin('/seed/nope', { method: 'PUT' })).status).toBe(404)
    expect((await admin('/seed/basico', { method: 'PUT' }, null)).status).toBe(401)
    expect((await admin('/seed', {}, 'errada')).status).toBe(401)
  })

  it('is disabled unless SEED_ENABLED is true', async () => {
    const original = env.SEED_ENABLED
    try {
      env.SEED_ENABLED = undefined
      expect((await admin('/seed')).status).toBe(404)
      expect((await admin('/seed/basico', { method: 'PUT' })).status).toBe(404)
      expect((await admin('/seed', { method: 'DELETE' })).status).toBe(404)
      expect((await admin('/seed/all', { method: 'DELETE' })).status).toBe(404)
    } finally {
      env.SEED_ENABLED = original
    }
  })
})
