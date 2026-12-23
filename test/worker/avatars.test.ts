import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GroupState } from '../../src/shared/contract'
import { addMember, api, avatarOf, loginAs, memberFor, put, resetDb } from './helpers'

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
