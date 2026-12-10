import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { addMember, api, post, resetDb } from './helpers'

beforeEach(resetDb)

const PIXEL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD'

function putAvatar(id: string, image: string) {
  return api(`/members/${id}/avatar`, { method: 'PUT', body: JSON.stringify({ image }) })
}

type State = { members: { id: string; name: string; avatar?: string }[] }

async function members(): Promise<State['members']> {
  return ((await (await api('/state')).json()) as State).members
}

describe('avatar', () => {
  it('stores, returns in state and removes an avatar', async () => {
    const id = await addMember('Ana')
    expect((await putAvatar(id, PIXEL)).status).toBe(204)
    expect(await members()).toEqual([{ id, name: 'Ana', avatar: PIXEL }])
    expect((await api(`/members/${id}/avatar`, { method: 'DELETE' })).status).toBe(204)
    expect(await members()).toEqual([{ id, name: 'Ana' }])
  })

  it('rejects invalid images and oversized payloads', async () => {
    const id = await addMember('Ana')
    expect((await putAvatar(id, 'data:text/html;base64,AAAA')).status).toBe(400)
    expect((await putAvatar(id, 'https://example.com/a.png')).status).toBe(400)
    expect((await putAvatar(id, `data:image/png;base64,${'A'.repeat(15_000)}`)).status).toBe(400)
  })

  it('returns 404 for an unknown member', async () => {
    expect((await putAvatar('nope', PIXEL)).status).toBe(404)
    expect((await api('/members/nope/avatar', { method: 'DELETE' })).status).toBe(404)
  })

  it('keeps the avatar when renaming', async () => {
    const id = await addMember('Ana')
    await putAvatar(id, PIXEL)
    await api(`/members/${id}`, { method: 'PATCH', body: JSON.stringify({ name: 'Ana Paula' }) })
    expect(await members()).toEqual([{ id, name: 'Ana Paula', avatar: PIXEL }])
  })
})

describe('presence', () => {
  it('lists who pinged recently', async () => {
    const ana = await addMember('Ana')
    const bia = await addMember('Bia')
    expect(await (await post('/presence', { memberId: null })).json()).toEqual({ online: [] })
    expect(await (await post('/presence', { memberId: ana })).json()).toEqual({ online: [ana] })
    expect(await (await post('/presence', { memberId: bia })).json()).toEqual({ online: [ana, bia] })
  })

  it('ignores unknown members and expires old pings', async () => {
    const ana = await addMember('Ana')
    expect(await (await post('/presence', { memberId: 'nope' })).json()).toEqual({ online: [] })
    await post('/presence', { memberId: ana })
    await env.DB.prepare('UPDATE members SET last_seen = ? WHERE id = ?')
      .bind(Math.floor(Date.now() / 1000) - 3600, ana)
      .run()
    expect(await (await post('/presence', { memberId: null })).json()).toEqual({ online: [] })
  })

  it('requires the access key and a valid body', async () => {
    expect((await api('/presence', { method: 'POST', body: '{}' }, null)).status).toBe(401)
    expect((await post('/presence', {})).status).toBe(400)
  })
})
