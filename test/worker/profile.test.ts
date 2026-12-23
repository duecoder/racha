import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GroupState } from '../../src/shared/contract'
import { addGroup, addMember, api, avatarOf, claim, loginAs, memberFor, post, put, resetDb, sha256Hex } from './helpers'

beforeEach(resetDb)

const PIXEL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD'
const OTHER = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBE'

type Me = { user: { name: string; avatar?: string; pixKey?: string; googlePhoto: boolean; googleLinked: boolean; onboarded: boolean } }

async function me(cookie: string): Promise<Me['user']> {
  return ((await (await api('/auth/me', {}, cookie)).json()) as Me).user
}

async function members(cookie?: string): Promise<GroupState['members']> {
  return ((await (await api('/state', {}, cookie)).json()) as GroupState).members
}

const del = (path: string, cookie?: string | null) => api(path, { method: 'DELETE' }, cookie)

describe('profile', () => {
  it('renames the account', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const res = await put('/me', { name: '  Ana   Maria ' }, session.cookie)
    expect(await res.json()).toEqual({ name: 'Ana Maria' })
    expect((await me(session.cookie)).name).toBe('Ana Maria')
    expect((await put('/me', { name: '  ' }, session.cookie)).status).toBe(422)
    expect((await put('/me', { name: 'x'.repeat(41) }, session.cookie)).status).toBe(422)
    expect((await put('/me', { name: 'x' }, null)).status).toBe(401)
  })

  it('renames only the groups where the member still has the account name', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await addGroup('g2')
    await addGroup('g3')
    const same = await memberFor('ana@example.com', 'Ana', 'g2')
    const nick = await memberFor('ana@example.com', 'Aninha', 'g3')
    expect((await me(ana.cookie)).name).toBe('Ana')
    expect((await put('/me', { name: 'Ana Maria' }, ana.cookie)).status).toBe(200)
    expect((await me(ana.cookie)).name).toBe('Ana Maria')
    const rows = await env.DB.prepare('SELECT id, name, name_key FROM members WHERE user_id = ?').bind(ana.userId).all<{ id: string; name: string; name_key: string }>()
    const byId = new Map(rows.results.map((row) => [row.id, row]))
    expect(byId.get(ana.id)).toMatchObject({ name: 'Ana Maria', name_key: 'g1:ana maria' })
    expect(byId.get(same.id)).toMatchObject({ name: 'Ana Maria', name_key: 'g2:ana maria' })
    expect(byId.get(nick.id)).toMatchObject({ name: 'Aninha', name_key: 'g3:aninha' })
  })

  it('keeps the account name independent from a member nickname', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind('Ana Google', ana.userId).run()
    expect((await me(ana.cookie)).name).toBe('Ana Google')
    expect((await put('/me', { name: 'Aninha' }, ana.cookie)).status).toBe(200)
    expect((await me(ana.cookie)).name).toBe('Aninha')
    expect((await members(ana.cookie)).find((member) => member.id === ana.id)?.name).toBe('Ana')
  })

  it('flags new accounts as not onboarded until they send name and optional pix', async () => {
    const ana = await loginAs('ana@example.com', 'Anaemail')
    expect((await me(ana.cookie)).onboarded).toBe(false)
    expect((await me(ana.cookie)).googleLinked).toBe(false)
    expect((await post('/me/onboarding', { name: '   ' }, ana.cookie)).status).toBe(422)
    expect((await post('/me/onboarding', { name: 'Ana Souza', pixKey: 'lixo' }, ana.cookie)).status).toBe(422)
    expect((await post('/me/onboarding', { name: 'Ana Souza' }, null)).status).toBe(401)
    expect((await me(ana.cookie)).onboarded).toBe(false)
    expect((await post('/me/onboarding', { name: '  Ana   Souza ', pixKey: '529.982.247-25' }, ana.cookie)).status).toBe(204)
    const after = await me(ana.cookie)
    expect(after).toMatchObject({ name: 'Ana Souza', onboarded: true, pixKey: '52998224725' })
  })

  it('accepts onboarding without a pix key and is safe to repeat', async () => {
    const bia = await loginAs('bia@example.com', 'Biaemail')
    expect((await post('/me/onboarding', { name: 'Bia', pixKey: null }, bia.cookie)).status).toBe(204)
    expect((await post('/me/onboarding', { name: 'Bia Lima', pixKey: '' }, bia.cookie)).status).toBe(204)
    expect(await me(bia.cookie)).toMatchObject({ name: 'Bia Lima', onboarded: true })
    expect((await me(bia.cookie)).pixKey).toBeUndefined()
  })

  it('rejects renaming the account to a name already taken', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await memberFor('bia@example.com', 'Bia')
    const res = await put('/me', { name: 'bia' }, ana.cookie)
    expect(res.status).toBe(409)
    expect((await me(ana.cookie)).name).toBe('Ana')
  })

  it('sets and removes the avatar', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    expect((await put('/me/avatar', { image: PIXEL }, session.cookie)).status).toBe(204)
    expect(await avatarOf((await me(session.cookie)).avatar)).toBe(PIXEL)
    expect((await put('/me/avatar', { image: 'nao' }, session.cookie)).status).toBe(400)
    expect((await del('/me/avatar', session.cookie)).status).toBe(204)
    expect((await me(session.cookie)).avatar).toBeUndefined()
  })

  it('shows the account avatar on its member, with the legacy one as fallback', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    const legacy = await addMember('Antigo')
    await put(`/members/${legacy}/avatar`, { image: OTHER })
    await put('/me/avatar', { image: PIXEL }, ana.cookie)
    const list = await members(ana.cookie)
    expect(await avatarOf(list.find((member) => member.id === ana.id)?.avatar)).toBe(PIXEL)
    expect(await avatarOf(list.find((member) => member.id === legacy)?.avatar)).toBe(OTHER)
  })

  it('removing the avatar also clears the legacy member avatar', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await env.DB.prepare('UPDATE members SET avatar = ? WHERE id = ?').bind(OTHER, ana.id).run()
    await put('/me/avatar', { image: PIXEL }, ana.cookie)
    await del('/me/avatar', ana.cookie)
    expect((await members(ana.cookie))[0]!.avatar).toBeUndefined()
  })

  it('keeps the member avatar and the account avatar in sync on the legacy route', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await put(`/members/${ana.id}/avatar`, { image: PIXEL }, ana.cookie)
    expect(await avatarOf((await me(ana.cookie)).avatar)).toBe(PIXEL)
    await del(`/members/${ana.id}/avatar`, ana.cookie)
    expect((await me(ana.cookie)).avatar).toBeUndefined()
  })

  it('keeps the existing member photo over the one auto-adopted from Google on claim', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: OTHER })
    const session = await loginAs('ana@example.com', 'Ana')
    await env.DB.prepare('UPDATE users SET avatar = ?1, avatar_google = ?1, google_sub = ? WHERE id = ?').bind(PIXEL, 'sub-ana', session.userId).run()
    await claim({ memberId: id }, session.cookie)
    expect(await avatarOf((await me(session.cookie)).avatar)).toBe(OTHER)
    const row = await env.DB.prepare('SELECT avatar_google FROM users WHERE id = ?').bind(session.userId).first<{ avatar_google: string }>()
    expect(row?.avatar_google).toBe(PIXEL)
  })

  it('copies the member avatar to the account on claim, only when the account has none', async () => {
    const id = await addMember('Ana')
    await put(`/members/${id}/avatar`, { image: OTHER })
    const first = await loginAs('ana@example.com', 'Ana')
    await claim({ memberId: id }, first.cookie)
    expect(await avatarOf((await me(first.cookie)).avatar)).toBe(OTHER)

    const second = await loginAs('bia@example.com', 'Bia')
    await put('/me/avatar', { image: PIXEL }, second.cookie)
    const other = await addMember('Bia')
    await put(`/members/${other}/avatar`, { image: OTHER })
    await claim({ memberId: other }, second.cookie)
    expect(await avatarOf((await me(second.cookie)).avatar)).toBe(PIXEL)
  })

  it('adopts the google photo only when the account has one', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const none = await post('/me/avatar/google', {}, session.cookie)
    expect(none.status).toBe(404)
    expect((await me(session.cookie)).googlePhoto).toBe(false)
    await env.DB.prepare('UPDATE users SET avatar_google = ? WHERE email = ?').bind(OTHER, 'ana@example.com').run()
    expect((await me(session.cookie)).googlePhoto).toBe(false)
    await env.DB.prepare("UPDATE users SET google_sub = 'sub' WHERE email = ?").bind('ana@example.com').run()
    expect((await me(session.cookie)).googlePhoto).toBe(true)
    expect((await post('/me/avatar/google', {}, session.cookie)).status).toBe(204)
    expect(await avatarOf((await me(session.cookie)).avatar)).toBe(OTHER)
  })
})

describe('account deletion', () => {
  it('removes personal data and keeps the member and the expenses', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    const bia = await memberFor('bia@example.com', 'Bia')
    await put('/me/avatar', { image: PIXEL }, ana.cookie)
    const expense = {
      kind: 'expense',
      description: 'Mercado',
      amount: 3000,
      paidBy: ana.id,
      date: '2026-12-04',
      split: { mode: 'equal', memberIds: [ana.id, bia.id] },
    }
    const { id } = (await (await post('/entries', expense, ana.cookie)).json()) as { id: string }
    const second = await loginAs('ana@example.com', 'Ana')
    await env.DB.prepare('INSERT INTO login_codes (id, email, client, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, 1, 2)')
      .bind('c1', 'ana@example.com', 'x', 'y')
      .run()

    const before = ((await (await api('/state', {}, bia.cookie)).json()) as GroupState).balances

    const res = await del('/me', ana.cookie)
    expect(res.status).toBe(204)
    expect(res.headers.get('Set-Cookie')).toContain('racha_session=;')
    expect((await api('/state', {}, ana.cookie)).status).toBe(401)
    expect((await api('/state', {}, second.cookie)).status).toBe(401)

    const counts = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM users WHERE email = 'ana@example.com') AS users,
              (SELECT COUNT(*) FROM sessions WHERE id = ?) AS sessions,
              (SELECT COUNT(*) FROM login_codes WHERE email = 'ana@example.com') AS codes,
              (SELECT COUNT(*) FROM entries WHERE id = ? AND created_by_user IS NULL) AS entries`,
    )
      .bind(await sha256Hex(ana.cookie.split('=')[1]!), id)
      .first<Record<string, number>>()
    expect(counts).toEqual({ users: 0, sessions: 0, codes: 0, entries: 1 })

    const state = (await (await api('/state', {}, bia.cookie)).json()) as GroupState
    const left = state.members.find((member) => member.id === ana.id)!
    expect(left.name).toMatch(/^Ex-participante [0-9a-f]{4}$/)
    expect(left.avatar).toBeUndefined()
    expect(left.claimed).toBeUndefined()
    expect(state.balances).toEqual(before)
    expect(state.entries.find((entry) => entry.id === id)?.canEdit).toBe(false)
    expect(JSON.stringify(state)).not.toContain('ana@example.com')
  })

  it('lets the same address start over with a new account', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    await del('/me', session.cookie)
    const again = await loginAs('ana@example.com', 'Ana')
    expect(((await (await api('/groups', {}, again.cookie)).json()) as { groups: unknown[] }).groups).toEqual([])
  })

  it('needs a session', async () => {
    expect((await del('/me', null)).status).toBe(401)
  })

  it('saves, normalizes and removes the pix key', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const saved = await put('/me/pix', { pixKey: '(11) 98765-4321' }, session.cookie)
    expect(await saved.json()).toEqual({ pixKey: '+5511987654321' })
    expect((await me(session.cookie)).pixKey).toBe('+5511987654321')
    expect((await put('/me/pix', { pixKey: 'lixo' }, session.cookie)).status).toBe(422)
    expect((await put('/me/pix', { pixKey: 'x' }, null)).status).toBe(401)
    expect(await (await put('/me/pix', { pixKey: null }, session.cookie)).json()).toEqual({ pixKey: null })
    expect((await me(session.cookie)).pixKey).toBeUndefined()
    await put('/me/pix', { pixKey: 'Ana@Exemplo.com' }, session.cookie)
    expect(await (await put('/me/pix', { pixKey: '  ' }, session.cookie)).json()).toEqual({ pixKey: null })
  })

  it('shows the pix key on the member for group members only, never in the export', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await put('/me/pix', { pixKey: 'ana@exemplo.com' }, ana.cookie)
    const bia = await memberFor('bia@example.com', 'Bia')
    expect((await members(bia.cookie)).find((member) => member.id === ana.id)?.pix).toBe('ana@exemplo.com')
    expect((await members(ana.cookie)).find((member) => member.id === ana.id)?.pix).toBe('ana@exemplo.com')
    const outsider = await loginAs('fora@example.com', 'Fora')
    expect((await api('/state', {}, outsider.cookie)).status).toBe(404)
    const exported = await (await api('/export', {}, bia.cookie)).text()
    expect(exported).not.toContain('ana@exemplo.com')
    const list = await (await api('/groups', {}, bia.cookie)).text()
    expect(list).not.toContain('ana@exemplo.com')
  })

  it('drops the pix key when the account is deleted', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await put('/me/pix', { pixKey: 'ana@exemplo.com' }, ana.cookie)
    await del('/me', ana.cookie)
    const state = await (await api('/state')).text()
    expect(state).not.toContain('ana@exemplo.com')
  })
})
