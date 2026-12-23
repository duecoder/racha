import { beforeEach, describe, expect, it } from 'vitest'
import type { GroupState, GroupSummary } from '../../src/shared/contract'
import { api, avatarOf, claim, loginAs, post, put, resetDb } from './helpers'

beforeEach(resetDb)

const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD'

async function owned() {
  const session = await loginAs('dona@example.com', 'Dona')
  const group = (await (await post('/groups', { name: 'Viagem' }, session.cookie)).json()) as GroupSummary
  return { ...session, id: group.id }
}

const stateOf = async (id: string, cookie: string) => (await (await api(`/groups/${id}/state`, {}, cookie)).json()) as GroupState
const listOf = async (cookie: string) => ((await (await api('/groups', {}, cookie)).json()) as { groups: GroupSummary[] }).groups

describe('group avatar', () => {
  it('lets the owner set and remove it, showing in state and in the list', async () => {
    const owner = await owned()
    expect((await put(`/groups/${owner.id}/avatar`, { image: IMAGE }, owner.cookie)).status).toBe(204)
    expect(await avatarOf((await stateOf(owner.id, owner.cookie)).groupAvatar)).toBe(IMAGE)
    expect(await avatarOf((await listOf(owner.cookie))[0]?.avatar)).toBe(IMAGE)
    expect((await api(`/groups/${owner.id}/avatar`, { method: 'DELETE' }, owner.cookie)).status).toBe(204)
    expect((await stateOf(owner.id, owner.cookie)).groupAvatar).toBeUndefined()
    expect((await listOf(owner.cookie))[0]?.avatar).toBeUndefined()
  })

  it('lets any member set it, blocks strangers and invalid images', async () => {
    const owner = await owned()
    const member = await loginAs('ana@example.com', 'Ana')
    expect((await claim({ newName: 'Ana' }, member.cookie, owner.id)).status).toBe(201)
    expect((await put(`/groups/${owner.id}/avatar`, { image: IMAGE }, member.cookie)).status).toBe(204)
    expect((await api(`/groups/${owner.id}/avatar`, { method: 'DELETE' }, member.cookie)).status).toBe(204)
    const stranger = await loginAs('fora@example.com', 'Fora')
    expect((await put(`/groups/${owner.id}/avatar`, { image: IMAGE }, stranger.cookie)).status).toBe(404)
    expect((await put(`/groups/${owner.id}/avatar`, { image: 'data:text/html;base64,AAAA' }, owner.cookie)).status).toBe(400)
    expect((await put(`/groups/${owner.id}/avatar`, { image: IMAGE }, null)).status).toBe(401)
  })

  it('is read-only on archived groups and allowed for the app admin', async () => {
    const owner = await owned()
    await post(`/groups/${owner.id}/archive`, {}, owner.cookie)
    expect((await put(`/groups/${owner.id}/avatar`, { image: IMAGE }, owner.cookie)).status).toBe(409)
    await post(`/groups/${owner.id}/unarchive`, {}, owner.cookie)
    expect((await put(`/groups/${owner.id}/avatar`, { image: IMAGE })).status).toBe(204)
    expect(await avatarOf((await stateOf(owner.id, owner.cookie)).groupAvatar)).toBe(IMAGE)
  })
})
