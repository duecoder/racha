import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { addMember, api, claim, loginAs, post, resetDb } from './helpers'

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
    expect(await members()).toEqual([{ id, name: 'Ana', avatar: expect.stringContaining(`/api/avatars/members/${id}?v=`), canEdit: true }])
    expect((await api(`/members/${id}/avatar`, { method: 'DELETE' })).status).toBe(204)
    expect(await members()).toEqual([{ id, name: 'Ana', canEdit: true }])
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
    expect(await members()).toEqual([{ id, name: 'Ana Paula', avatar: expect.stringContaining(`/api/avatars/members/${id}?v=`), canEdit: true }])
  })
})

describe('presence', () => {
  async function linked(name: string, email: string): Promise<{ id: string; cookie: string }> {
    const session = await loginAs(email, name)
    const res = await claim({ newName: name }, session.cookie)
    return { id: ((await res.json()) as { memberId: string }).memberId, cookie: session.cookie }
  }

  it('lists who pinged recently, using the member of the session', async () => {
    const ana = await linked('Ana', 'ana@example.com')
    const bia = await linked('Bia', 'bia@example.com')
    expect(await (await post('/presence', {})).json()).toEqual({ online: [] })
    expect(await (await post('/presence', {}, ana.cookie)).json()).toEqual({ online: [ana.id] })
    expect(await (await post('/presence', {}, bia.cookie)).json()).toEqual({ online: [ana.id, bia.id] })
  })

  it('expires old pings', async () => {
    const ana = await linked('Ana', 'ana@example.com')
    await post('/presence', {}, ana.cookie)
    await env.DB.prepare('UPDATE members SET last_seen = ? WHERE id = ?')
      .bind(Math.floor(Date.now() / 1000) - 3600, ana.id)
      .run()
    expect(await (await post('/presence', {})).json()).toEqual({ online: [] })
  })

  it('requires a session', async () => {
    expect((await api('/presence', { method: 'POST', body: '{}' }, null)).status).toBe(401)
  })
})
