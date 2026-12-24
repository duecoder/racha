import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AdminGroup, GroupState } from '../../src/shared/contract'
import { ADMIN_EMAIL, addMember, api, avatarOf, loginAs, memberFor, put, resetDb } from './helpers'

beforeEach(resetDb)

const PHOTO = 'data:image/png;base64,iVBORw0KGgo='
const OTHER = 'data:image/jpeg;base64,/9j/4AAQ'

async function stateOf(cookie?: string): Promise<GroupState> {
  return (await (await api('/state', {}, cookie)).json()) as GroupState
}

function photo(url: string, cookie?: string | null): Promise<Response> {
  return api(url.replace(/^\/api/, ''), {}, cookie)
}

describe('avatar links', () => {
  it('serves the photo by a versioned link, cached in the browser', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    expect((await put('/me/avatar', { image: PHOTO }, ana.cookie)).status).toBe(204)
    const url = (await stateOf(ana.cookie)).members[0]!.avatar!
    expect(url).toMatch(/^\/api\/avatars\/members\/[^/]+\?v=[0-9a-f]{32}$/)
    const res = await photo(url, ana.cookie)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable')
    expect([...new Uint8Array(await res.arrayBuffer())].slice(0, 4)).toEqual([0x89, 0x50, 0x4e, 0x47])
  })

  it('changes the link with the photo and refuses the old one', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: PHOTO })
    const first = (await stateOf()).members[0]!.avatar!
    await put(`/members/${id}/avatar`, { image: OTHER })
    const second = (await stateOf()).members[0]!.avatar!
    expect(second).not.toBe(first)
    const stale = await photo(first)
    expect(stale.status).toBe(404)
    expect(stale.headers.get('Cache-Control')).toBe('no-store')
    expect((await photo(second)).status).toBe(200)
  })

  it('needs a session and the exact version', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: PHOTO })
    const url = (await stateOf()).members[0]!.avatar!
    const stranger = await loginAs('fora@example.com')
    expect((await photo(url, null)).status).toBe(401)
    expect((await photo(url.split('?')[0]!, stranger.cookie)).status).toBe(404)
    expect((await photo(`${url.split('?')[0]}?v=${'0'.repeat(32)}`, stranger.cookie)).status).toBe(404)
    expect((await photo('/api/avatars/entries/x?v=1')).status).toBe(404)
    expect((await photo('/api/avatars/users/nada?v=1')).status).toBe(404)
  })

  it('keeps the image itself in the export', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: PHOTO })
    await env.DB.prepare("UPDATE groups SET avatar = ? WHERE id = 'g1'").bind(OTHER).run()
    const exported = (await (await api('/export')).json()) as GroupState
    expect(exported.members[0]!.avatar).toBe(PHOTO)
    expect(exported.groupAvatar).toBe(OTHER)
    const state = await stateOf()
    expect(state.groupAvatar).toMatch(/^\/api\/avatars\/groups\/g1\?v=/)
    expect(await avatarOf(state.groupAvatar)).toBe(OTHER)
  })
})

describe('full size photos', () => {
  const FULL = `data:image/jpeg;base64,${'/9j/'.repeat(20000)}`

  async function stored(): Promise<number> {
    return (await env.DB.prepare('SELECT COUNT(*) AS n FROM avatar_photos').first<{ n: number }>())!.n
  }

  it('serves the large photo on request and the small one otherwise', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    expect((await put('/me/avatar', { image: OTHER, full: FULL }, ana.cookie)).status).toBe(204)
    const url = (await stateOf(ana.cookie)).members[0]!.avatar!
    expect(await avatarOf(url)).not.toBe(FULL)
    const large = await photo(`${url}&full=1`, ana.cookie)
    expect(large.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable')
    expect((await large.arrayBuffer()).byteLength).toBe(60000)
  })

  it('falls back to the small photo with a short cache', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: PHOTO })
    const url = (await stateOf()).members[0]!.avatar!
    const res = await photo(`${url}&full=1`)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=3600')
    expect(res.headers.get('Content-Type')).toBe('image/png')
  })

  it('drops the large photo when nobody uses the small one any more', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: PHOTO, full: FULL })
    expect(await stored()).toBe(1)
    await put(`/members/${id}/avatar`, { image: OTHER, full: FULL })
    expect(await stored()).toBe(1)
    await api(`/members/${id}/avatar`, { method: 'DELETE' })
    expect(await stored()).toBe(0)
    const ana = await memberFor('ana@example.com', 'Ana Conta')
    await put('/me/avatar', { image: OTHER, full: FULL }, ana.cookie)
    expect((await api('/me', { method: 'DELETE' }, ana.cookie)).status).toBe(204)
    expect(await stored()).toBe(0)
  })

  it('rejects an oversized large photo', async () => {
    const id = await addMember('Ana')
    expect((await put(`/members/${id}/avatar`, { image: PHOTO, full: `data:image/jpeg;base64,${'A'.repeat(200_000)}` })).status).toBe(400)
  })

  it('keeps each owner with their own large photo', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await put('/me/avatar', { image: PHOTO, full: FULL }, ana.cookie)
    const bia = await addMember('Bia')
    await put(`/members/${bia}/avatar`, { image: PHOTO, full: `data:image/jpeg;base64,${'AAAA'.repeat(10)}` })
    const mine = (await stateOf(ana.cookie)).members.find((member) => member.name === 'Ana')!.avatar!
    expect((await (await photo(`${mine}&full=1`, ana.cookie)).arrayBuffer()).byteLength).toBe(60000)
  })
})

describe('back office group photos', () => {
  it('links the group photo in the admin list', async () => {
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    await put('/groups/g1/avatar', { image: PHOTO })
    const { groups } = (await (await api('/backoffice/groups', {}, admin.cookie)).json()) as { groups: AdminGroup[] }
    const url = groups.find((group) => group.id === 'g1')!.avatar!
    expect(url).toContain('/api/avatars/groups/g1?v=')
    expect(await avatarOf(url)).toBe(PHOTO)
  })
})

