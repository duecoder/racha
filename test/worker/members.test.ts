import { beforeEach, describe, expect, it } from 'vitest'
import { api, post, resetDb } from './helpers'

beforeEach(resetDb)

async function patch(id: string, name: string) {
  return api(`/members/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) })
}

describe('members', () => {
  it('creates and lists members', async () => {
    const res = await post('/members', { name: '  Ana  ' })
    expect(res.status).toBe(201)
    const member = (await res.json()) as { id: string; name: string }
    expect(member.name).toBe('Ana')
    const state = (await (await api('/state')).json()) as { members: unknown[]; groupName: string }
    expect(state.members).toEqual([member])
    expect(state.groupName).toBe('Racha da galera')
  })

  it('rejects duplicate names ignoring case and accents', async () => {
    await post('/members', { name: 'José' })
    const res = await post('/members', { name: 'jose' })
    expect(res.status).toBe(409)
  })

  it('validates name length', async () => {
    expect((await post('/members', { name: '   ' })).status).toBe(422)
    expect((await post('/members', { name: 'x'.repeat(41) })).status).toBe(422)
    expect((await post('/members', { name: 'x'.repeat(40) })).status).toBe(201)
  })

  it('renames, allows case-only change, and blocks duplicates', async () => {
    const ana = (await (await post('/members', { name: 'Ana' })).json()) as { id: string }
    await post('/members', { name: 'Bruno' })
    expect((await patch(ana.id, 'ANA')).status).toBe(200)
    expect((await patch(ana.id, 'bruno')).status).toBe(409)
    const renamed = await patch(ana.id, 'Ana Paula')
    expect(await renamed.json()).toEqual({ id: ana.id, name: 'Ana Paula' })
    expect((await patch(ana.id, '')).status).toBe(422)
  })

  it('returns 404 when renaming an unknown member', async () => {
    expect((await patch('nope', 'X')).status).toBe(404)
  })

  it('limits the group to 30 people', async () => {
    for (let i = 0; i < 30; i++) expect((await post('/members', { name: `P${i}` })).status).toBe(201)
    expect((await post('/members', { name: 'extra' })).status).toBe(422)
  })
})
