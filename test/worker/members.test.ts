import { beforeEach, describe, expect, it } from 'vitest'
import { addMember, api, post, resetDb } from './helpers'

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
    expect(state.members).toEqual([{ ...member, canEdit: true }])
    expect(state.groupName).toBe('Racha')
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

describe('priority receiver', () => {
  function putPriority(id: string, receiverId: string | null) {
    return api(`/members/${id}/priority`, { method: 'PUT', body: JSON.stringify({ receiverId }) })
  }

  type State = {
    members: { id: string; name: string; priorityReceiverId?: string }[]
    settlements: { from: string; to: string; amount: number }[]
  }

  it('stores and clears the priority receiver', async () => {
    const palito = await addMember('Palito')
    const eduardo = await addMember('Eduardo')
    expect((await putPriority(palito, eduardo)).status).toBe(204)
    let state = (await (await api('/state')).json()) as State
    expect(state.members.find((m) => m.id === palito)?.priorityReceiverId).toBe(eduardo)
    expect((await putPriority(palito, null)).status).toBe(204)
    state = (await (await api('/state')).json()) as State
    expect(state.members.find((m) => m.id === palito)).toEqual({ id: palito, name: 'Palito', canEdit: true })
  })

  it('validates the members involved', async () => {
    const palito = await addMember('Palito')
    expect((await putPriority(palito, palito)).status).toBe(422)
    expect((await putPriority(palito, 'nope')).status).toBe(400)
    expect((await putPriority('nope', null)).status).toBe(404)
  })

  it('routes the largest payment to the priority receiver in the settlements', async () => {
    const ana = await addMember('Ana')
    const eduardo = await addMember('Eduardo')
    const palito = await addMember('Palito')
    await post('/entries', { kind: 'expense', description: 'A', amount: 7000, paidBy: ana, date: '2026-12-04', split: { mode: 'equal', memberIds: [palito] } })
    await post('/entries', { kind: 'expense', description: 'E', amount: 3000, paidBy: eduardo, date: '2026-12-04', split: { mode: 'equal', memberIds: [palito] } })
    const before = (await (await api('/state')).json()) as State
    expect(before.settlements[0]).toEqual({ from: palito, to: ana, amount: 7000 })
    await putPriority(palito, eduardo)
    const after = (await (await api('/state')).json()) as State
    expect(after.settlements).toEqual([
      { from: palito, to: eduardo, amount: 3000 },
      { from: palito, to: ana, amount: 7000 },
    ])
  })
})
