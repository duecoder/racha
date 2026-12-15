import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { addMember, api, loginAs, memberFor, post, resetDb } from './helpers'

beforeEach(resetDb)

type State = { members: { id: string; name: string; claimed?: true }[] }

async function code(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code
}

describe('claim a member', () => {
  it('links the account to an unclaimed member', async () => {
    const id = await addMember('Ana')
    const session = await loginAs('ana@example.com', 'Ana')
    const res = await post('/me/claim', { memberId: id }, session.cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ memberId: id })
    const me = (await (await api('/auth/me', {}, session.cookie)).json()) as { user: { memberId: string } }
    expect(me.user.memberId).toBe(id)
    const state = (await (await api('/state')).json()) as State
    expect(state.members.find((member) => member.id === id)?.claimed).toBe(true)
  })

  it('fails with 409 when the member already has an owner', async () => {
    const id = await addMember('Ana')
    const first = await loginAs('ana@example.com', 'Ana')
    const second = await loginAs('outra@example.com', 'Outra')
    expect((await post('/me/claim', { memberId: id }, first.cookie)).status).toBe(200)
    const res = await post('/me/claim', { memberId: id }, second.cookie)
    expect(res.status).toBe(409)
    expect(await code(res)).toBe('member_taken')
  })

  it('fails with 409 when the account already has a member', async () => {
    const one = await addMember('Ana')
    const two = await addMember('Bia')
    const session = await loginAs('ana@example.com', 'Ana')
    await post('/me/claim', { memberId: one }, session.cookie)
    const res = await post('/me/claim', { memberId: two }, session.cookie)
    expect(res.status).toBe(409)
    expect(await code(res)).toBe('already_linked')
    expect((await post('/me/claim', { newName: 'Outro' }, session.cookie)).status).toBe(409)
  })

  it('is atomic when two accounts claim the same member at once', async () => {
    const id = await addMember('Ana')
    const first = await loginAs('a@example.com', 'A')
    const second = await loginAs('b@example.com', 'B')
    const results = await Promise.all([post('/me/claim', { memberId: id }, first.cookie), post('/me/claim', { memberId: id }, second.cookie)])
    expect(results.map((res) => res.status).sort()).toEqual([200, 409])
    const owners = await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE user_id IS NOT NULL').first<{ n: number }>()
    expect(owners!.n).toBe(1)
  })

  it('is atomic when one account claims two members at once', async () => {
    const one = await addMember('Ana')
    const two = await addMember('Bia')
    const session = await loginAs('a@example.com', 'A')
    const results = await Promise.all([post('/me/claim', { memberId: one }, session.cookie), post('/me/claim', { memberId: two }, session.cookie)])
    expect(results.map((res) => res.status).sort()).toEqual([200, 409])
  })

  it('returns 404 for unknown members and 400 for bad bodies', async () => {
    expect((await post('/me/claim', { memberId: 'nada' })).status).toBe(404)
    expect((await post('/me/claim', {})).status).toBe(400)
    expect((await post('/me/claim', { memberId: 'x' }, null)).status).toBe(401)
  })

  it('creates a new member for the account', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const res = await post('/me/claim', { newName: '  Ana   Paula ' }, session.cookie)
    expect(res.status).toBe(201)
    const { memberId } = (await res.json()) as { memberId: string }
    const state = (await (await api('/state')).json()) as State
    expect(state.members).toMatchObject([{ id: memberId, name: 'Ana Paula', claimed: true }])
  })

  it('validates the new member name and the group size', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    expect((await post('/me/claim', { newName: '   ' }, session.cookie)).status).toBe(422)
    expect((await post('/me/claim', { newName: 'x'.repeat(41) }, session.cookie)).status).toBe(422)
    await addMember('Jose')
    const dup = await post('/me/claim', { newName: 'josé' }, session.cookie)
    expect(dup.status).toBe(409)
    expect(await code(dup)).toBe('duplicate_name')
    for (let i = 0; i < 29; i++) await addMember(`P${i}`)
    const full = await post('/me/claim', { newName: 'Sobrou' }, session.cookie)
    expect(full.status).toBe(422)
    expect(await code(full)).toBe('too_many_members')
  })

  it('maps a database level conflict on the account to 409', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind('ana@example.com').first<{ id: string }>()
    await env.DB.prepare("INSERT INTO members (id, name, name_key, created_at, user_id) VALUES ('m1', 'Ana', 'ana', 'x', ?)").bind(user!.id).run()
    const res = await post('/me/claim', { newName: 'Outra' }, session.cookie)
    expect(res.status).toBe(409)
    expect(await code(res)).toBe('already_linked')
  })

  it('works for members created by the account itself', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    expect(ana.id).toBeTruthy()
  })
})
