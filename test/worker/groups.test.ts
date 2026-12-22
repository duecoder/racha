import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GroupState, GroupSummary, InviteCreated, InvitePreview } from '../../src/shared/contract'
import { ADMIN_EMAIL, GROUP, addGroup, addMember, api, claim, inviteToken, loginAs, memberFor, post, put, resetDb, sha256Hex } from './helpers'

beforeEach(resetDb)

const expense = (paidBy: string, memberIds: string[], amount = 3000) => ({
  kind: 'expense',
  description: 'Mercado',
  amount,
  paidBy,
  date: '2026-12-04',
  split: { mode: 'equal', memberIds },
})

async function code(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code
}

function remove(path: string, cookie: string) {
  return api(path, { method: 'DELETE' }, cookie)
}

function patch(path: string, body: unknown, cookie: string) {
  return api(path, { method: 'PATCH', body: JSON.stringify(body) }, cookie)
}

async function groupsOf(cookie: string): Promise<GroupSummary[]> {
  return ((await (await api('/groups', {}, cookie)).json()) as { groups: GroupSummary[] }).groups
}

async function owned(email = 'dona@example.com', name = 'Dona', groupName = 'Viagem') {
  const session = await loginAs(email, name)
  const res = await post('/groups', { name: groupName }, session.cookie)
  const group = (await res.json()) as GroupSummary
  return { ...session, group, id: group.id }
}

async function stateOf(id: string, cookie: string): Promise<GroupState> {
  return (await (await api(`/groups/${id}/state`, {}, cookie)).json()) as GroupState
}

describe('migration backfill', () => {
  it('moves legacy members and entries into the Praia group, idempotently', async () => {
    await env.DB.prepare("INSERT INTO members (id, name, name_key, created_at) VALUES ('old1', 'Ana', 'ana', 'x')").run()
    await env.DB.prepare(
      "INSERT INTO entries (id, kind, amount, from_id, to_id, date, created_at, updated_at) VALUES ('oe1', 'payment', 5, 'old1', 'old1', '2026-12-01', 'x', 'x')",
    ).run()
    const migration = (env.TEST_MIGRATIONS as { name: string; queries: string[] }[]).find((item) => item.name.startsWith('0009'))!
    const data = migration.queries.filter((query) => /^\s*(INSERT|UPDATE)/i.test(query))
    expect(data).toHaveLength(3)
    for (let round = 0; round < 2; round++) for (const query of data) await env.DB.prepare(query).run()
    const praia = await env.DB.prepare("SELECT name, currency, created_by_user FROM groups WHERE id = 'praia'").first()
    expect(praia).toEqual({ name: 'Praia', currency: 'BRL', created_by_user: null })
    expect((await env.DB.prepare("SELECT group_id, role FROM members WHERE id = 'old1'").first())).toEqual({ group_id: 'praia', role: 'member' })
    expect((await env.DB.prepare("SELECT group_id FROM entries WHERE id = 'oe1'").first())).toEqual({ group_id: 'praia' })
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM groups WHERE id = 'praia'").first<{ n: number }>())!.n).toBe(1)
  })

  it('lets the same account join several groups but only once per group', async () => {
    const ana = await loginAs('ana@example.com', 'Ana')
    await addGroup('g2')
    await claim({ newName: 'Ana' }, ana.cookie)
    await claim({ newName: 'Ana' }, ana.cookie, 'g2')
    expect((await groupsOf(ana.cookie)).map((group) => group.id).sort()).toEqual(['g1', 'g2'])
    const dup = await claim({ newName: 'Ana' }, ana.cookie)
    expect(dup.status).toBe(409)
    expect(await code(dup)).toBe('already_member')
    await expect(
      env.DB.prepare("INSERT INTO members (id, name, name_key, created_at, user_id, group_id) VALUES ('x', 'A', 'g1:aa', 'x', ?, 'g1')").bind(ana.userId).run(),
    ).rejects.toThrow()
  })

  it('keeps the same name in different groups', async () => {
    await addGroup('g2')
    expect((await post('/groups/g2/members', { name: 'Ana' })).status).toBe(201)
    expect((await post('/members', { name: 'Ana' })).status).toBe(201)
    expect((await post('/members', { name: 'ana' })).status).toBe(409)
  })
})

describe('groups list and creation', () => {
  it('creates a group with the creator as owner and the account name', async () => {
    const session = await loginAs('dona@example.com', 'Dona Maria')
    const res = await post('/groups', { name: '  Viagem  ' }, session.cookie)
    expect(res.status).toBe(201)
    const group = (await res.json()) as GroupSummary
    expect(group).toMatchObject({ name: 'Viagem', role: 'owner', members: 1, balance: 0, archived: false, currency: 'BRL' })
    const state = await stateOf(group.id, session.cookie)
    expect(state.members).toMatchObject([{ name: 'Dona Maria', owner: true, claimed: true }])
    expect(state.viewer).toEqual({ memberId: state.members[0]!.id, isOwner: true })
    expect(state.groupName).toBe('Viagem')
  })

  it('uses the member name given at creation instead of the account name', async () => {
    const session = await loginAs('dona@example.com', 'Donamaria')
    const res = await post('/groups', { name: 'Viagem', memberName: '  Maria  da   Praia ' }, session.cookie)
    const group = (await res.json()) as GroupSummary
    const state = await stateOf(group.id, session.cookie)
    expect(state.members).toMatchObject([{ name: 'Maria da Praia', owner: true }])
    expect((await post('/groups', { name: 'Outro', memberName: '   ' }, session.cookie)).status).toBe(422)
  })

  it('validates the group name', async () => {
    const session = await loginAs('dona@example.com', 'Dona')
    expect((await post('/groups', { name: '   ' }, session.cookie)).status).toBe(422)
    expect((await post('/groups', {}, session.cookie)).status).toBe(400)
    expect((await post('/groups', { name: 'x' }, null)).status).toBe(401)
  })

  it('lists my groups with member count and net balance', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    const bia = await memberFor('bia@example.com', 'Bia')
    await post('/entries', expense(ana.id, [ana.id, bia.id]), ana.cookie)
    await post('/entries', { kind: 'payment', amount: 500, from: bia.id, to: ana.id, date: '2026-12-04' }, bia.cookie)
    expect(await groupsOf(ana.cookie)).toEqual([
      { id: GROUP, name: 'Racha', currency: 'BRL', role: 'member', members: 2, balance: 1000, archived: false },
    ])
    expect((await groupsOf(bia.cookie))[0]!.balance).toBe(-1000)
    expect(await groupsOf((await loginAs('x@example.com', 'X')).cookie)).toEqual([])
  })

  it('limits groups per user and creations per hour', async () => {
    const session = await loginAs('muitos@example.com', 'Muitos')
    for (let i = 0; i < 5; i++) expect((await post('/groups', { name: `G${i}` }, session.cookie)).status).toBe(201)
    const hot = await post('/groups', { name: 'G5' }, session.cookie)
    expect(hot.status).toBe(429)
    expect(hot.headers.get('Retry-After')).toBe('3600')

    const other = await loginAs('outro@example.com', 'Outro')
    for (let i = 0; i < 20; i++) await addGroup(`lim${i}`)
    for (let i = 0; i < 20; i++) await memberFor(`lim${i}@example.com`, 'L', `lim${i}`)
    const rows = await env.DB.prepare("SELECT id FROM members WHERE group_id LIKE 'lim%'").all<{ id: string }>()
    for (const row of rows.results) await env.DB.prepare('UPDATE members SET user_id = ? WHERE id = ?').bind(other.userId, row.id).run().catch(() => undefined)
    const memberships = await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE user_id = ?').bind(other.userId).first<{ n: number }>()
    expect(memberships!.n).toBe(20)
    const full = await post('/groups', { name: 'Demais' }, other.cookie)
    expect(full.status).toBe(422)
    expect(await code(full)).toBe('too_many_groups')
    const joined = await claim({ newName: 'Outro' }, other.cookie)
    expect(joined.status).toBe(422)
  })
})

describe('isolation between groups', () => {
  it('does not let a member read or write another group', async () => {
    const dona = await owned()
    const ana = await memberFor('ana@example.com', 'Ana')
    expect((await api(`/groups/${dona.id}/state`, {}, ana.cookie)).status).toBe(404)
    expect((await api(`/groups/${dona.id}/export`, {}, ana.cookie)).status).toBe(404)
    expect((await post(`/groups/${dona.id}/entries`, expense(ana.id, [ana.id]), ana.cookie)).status).toBe(404)
    expect((await post(`/groups/${dona.id}/presence`, {}, ana.cookie)).status).toBe(404)
    expect((await post(`/groups/${dona.id}/invites`, {}, ana.cookie)).status).toBe(404)
    expect((await api('/groups/nao-existe/state', {}, ana.cookie)).status).toBe(404)
    expect((await api(`/groups/${dona.id}/state`, {}, null)).status).toBe(401)
    expect((await stateOf(GROUP, ana.cookie)).members).toHaveLength(1)
  })

  it('does not accept members, entries or receipts from another group', async () => {
    const dona = await owned()
    const ana = await memberFor('ana@example.com', 'Ana')
    const donaMember = (await stateOf(dona.id, dona.cookie)).members[0]!.id
    const foreign = await post('/entries', expense(donaMember, [ana.id]), ana.cookie)
    expect(foreign.status).toBe(400)
    const mine = await post(`/groups/${dona.id}/entries`, expense(donaMember, [donaMember]), dona.cookie)
    const { id } = (await mine.json()) as { id: string }
    expect((await put(`/entries/${id}`, expense(ana.id, [ana.id]), ana.cookie)).status).toBe(404)
    expect((await remove(`/entries/${id}`, ana.cookie)).status).toBe(404)
    expect((await api(`/entries/${id}/receipt`, {}, ana.cookie)).status).toBe(404)
    expect((await patch(`/members/${donaMember}`, { name: 'X' }, ana.cookie)).status).toBe(404)
    expect((await stateOf(dona.id, dona.cookie)).entries).toHaveLength(1)
    expect((await stateOf(GROUP, ana.cookie)).entries).toHaveLength(0)
  })

  it('scopes presence to the group', async () => {
    const dona = await owned()
    const ana = await memberFor('ana@example.com', 'Ana')
    await post('/presence', {}, ana.cookie)
    const res = await post(`/groups/${dona.id}/presence`, {}, dona.cookie)
    expect(((await res.json()) as { online: string[] }).online).toHaveLength(1)
  })

  it('lets app admins into any group', async () => {
    const dona = await owned()
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const state = await stateOf(dona.id, admin.cookie)
    expect(state.viewer).toEqual({ memberId: null, isOwner: false })
    expect((await patch(`/groups/${dona.id}`, { name: 'Renomeado' }, admin.cookie)).status).toBe(200)
    expect((await post(`/groups/${dona.id}/members`, { name: 'Sem conta' }, admin.cookie)).status).toBe(201)
    expect((await groupsOf(admin.cookie))).toEqual([])
  })
})

describe('members without account', () => {
  it('only app admins can create them', async () => {
    const dona = await owned()
    const res = await post(`/groups/${dona.id}/members`, { name: 'Fulano' }, dona.cookie)
    expect(res.status).toBe(403)
    expect((await post('/members', { name: 'Fulano' })).status).toBe(201)
  })
})

describe('invite labels and stored links', () => {
  it('stores a trimmed label and lets managers copy the link again', async () => {
    const dona = await owned()
    const created = (await (await post(`/groups/${dona.id}/invites`, { label: '  Família   toda ' }, dona.cookie)).json()) as InviteCreated
    expect(created.label).toBe('Família toda')
    const other = (await (await post(`/groups/${dona.id}/invites`, {}, dona.cookie)).json()) as InviteCreated
    expect(other.label).toBeUndefined()
    const list = ((await (await api(`/groups/${dona.id}/invites`, {}, dona.cookie)).json()) as { invites: { id: string; label?: string; copyable?: boolean }[] }).invites
    expect(list.find((item) => item.id === created.id)).toMatchObject({ label: 'Família toda', copyable: true })
    expect(list.find((item) => item.id === other.id)?.label).toBeUndefined()
    const link = (await (await api(`/groups/${dona.id}/invites/${created.id}/link`, {}, dona.cookie)).json()) as { token: string }
    expect(link.token).toBe(created.token)
    expect((await api(`/invites/${link.token}`, {}, dona.cookie)).status).toBe(200)
  })

  it('lets members see the link and hides old invites without a sealed copy', async () => {
    const dona = await owned()
    const created = (await (await post(`/groups/${dona.id}/invites`, {}, dona.cookie)).json()) as InviteCreated
    const ana = await loginAs('ana@example.com', 'Ana')
    await claim({ newName: 'Ana' }, ana.cookie, dona.id)
    expect((await api(`/groups/${dona.id}/invites/${created.id}/link`, {}, ana.cookie)).status).toBe(200)
    await env.DB.prepare('UPDATE group_invites SET token_sealed = NULL WHERE id = ?').bind(created.id).run()
    expect((await api(`/groups/${dona.id}/invites/${created.id}/link`, {}, dona.cookie)).status).toBe(404)
    const list = ((await (await api(`/groups/${dona.id}/invites`, {}, dona.cookie)).json()) as { invites: { copyable?: boolean }[] }).invites
    expect(list[0]?.copyable).toBeUndefined()
    expect((await api(`/groups/${dona.id}/invites/missing/link`, {}, dona.cookie)).status).toBe(404)
  })
})

describe('invites', () => {
  it('creates, lists and revokes invites, keeping the token only as a hash and a sealed copy', async () => {
    const dona = await owned()
    const res = await post(`/groups/${dona.id}/invites`, {}, dona.cookie)
    expect(res.status).toBe(201)
    const invite = (await res.json()) as InviteCreated
    expect(invite.token).toMatch(/^[0-9a-f]{48}$/)
    const stored = await env.DB.prepare('SELECT token_hash FROM group_invites WHERE id = ?').bind(invite.id).first<{ token_hash: string }>()
    expect(stored!.token_hash).toBe(await sha256Hex(invite.token))
    const list = (await (await api(`/groups/${dona.id}/invites`, {}, dona.cookie)).json()) as { invites: { id: string }[] }
    expect(list.invites.map((item) => item.id)).toEqual([invite.id])
    expect(JSON.stringify(list)).not.toContain(invite.token)
    const sealed = await env.DB.prepare('SELECT token_sealed FROM group_invites WHERE id = ?').bind(invite.id).first<{ token_sealed: string }>()
    expect(sealed!.token_sealed).not.toContain(invite.token)
    expect((await remove(`/groups/${dona.id}/invites/${invite.id}`, dona.cookie)).status).toBe(204)
    expect((await remove(`/groups/${dona.id}/invites/${invite.id}`, dona.cookie)).status).toBe(404)
    expect(((await (await api(`/groups/${dona.id}/invites`, {}, dona.cookie)).json()) as { invites: unknown[] }).invites).toEqual([])
    expect((await api(`/invites/${invite.token}`, {}, dona.cookie)).status).toBe(404)
  })

  it('lets any member manage invites, caps active invites and keeps outsiders out', async () => {
    const dona = await owned()
    const token = await inviteToken(dona.id)
    const ana = await loginAs('ana@example.com', 'Ana')
    await post(`/invites/${token}/join`, { newName: 'Ana' }, ana.cookie)
    const bySelf = await post(`/groups/${dona.id}/invites`, {}, ana.cookie)
    expect(bySelf.status).toBe(201)
    expect(((await (await api(`/groups/${dona.id}/invites`, {}, ana.cookie)).json()) as { invites: unknown[] }).invites.length).toBeGreaterThan(0)
    expect((await remove(`/groups/${dona.id}/invites/${((await bySelf.json()) as InviteCreated).id}`, ana.cookie)).status).toBe(204)
    const outsider = await loginAs('fora@example.com', 'Fora')
    expect((await post(`/groups/${dona.id}/invites`, {}, outsider.cookie)).status).toBe(404)
    for (let i = 0; i < 9; i++) expect((await post(`/groups/${dona.id}/invites`, {}, dona.cookie)).status).toBe(201)
    const over = await post(`/groups/${dona.id}/invites`, {}, dona.cookie)
    expect(over.status).toBe(422)
    expect(await code(over)).toBe('too_many_invites')
  })

  it('previews the group with unclaimed members and requires login', async () => {
    await addMember('Legado')
    await memberFor('ana@example.com', 'Ana')
    const token = await inviteToken()
    const visitor = await loginAs('novo@example.com', 'Novo')
    const preview = (await (await api(`/invites/${token}`, {}, visitor.cookie)).json()) as InvitePreview
    expect(preview).toMatchObject({ groupName: 'Racha', members: 2, archived: false, memberGroupId: null })
    expect(preview.unclaimed.map((member) => member.name)).toEqual(['Legado'])
    expect((await api(`/invites/${token}`, {}, null)).status).toBe(401)
    const ana = await loginAs('ana@example.com', 'Ana')
    expect(((await (await api(`/invites/${token}`, {}, ana.cookie)).json()) as InvitePreview).memberGroupId).toBe(GROUP)
  })

  it('joins by claiming a legacy member', async () => {
    const id = await addMember('Legado')
    const token = await inviteToken()
    const visitor = await loginAs('legado@example.com', 'Legado')
    const res = await post(`/invites/${token}/join`, { memberId: id }, visitor.cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ groupId: GROUP, memberId: id })
    expect((await stateOf(GROUP, visitor.cookie)).members.find((member) => member.id === id)?.claimed).toBe(true)
    const again = await claim({ memberId: id }, (await loginAs('outra@example.com', 'Outra')).cookie)
    expect(again.status).toBe(409)
    expect(await code(again)).toBe('member_taken')
  })

  it('rejects claiming unknown members and members of another group', async () => {
    await addGroup('g2')
    const other = (await (await post('/groups/g2/members', { name: 'Alheio' })).json()) as { id: string }
    const visitor = await loginAs('v@example.com', 'V')
    expect((await claim({ memberId: 'nada' }, visitor.cookie)).status).toBe(404)
    expect((await claim({ memberId: other.id }, visitor.cookie)).status).toBe(404)
    expect((await claim({}  as { newName: string }, visitor.cookie)).status).toBe(400)
  })

  it('is atomic when two accounts claim the same member', async () => {
    const id = await addMember('Legado')
    const first = await loginAs('a@example.com', 'A')
    const second = await loginAs('b@example.com', 'B')
    const results = await Promise.all([claim({ memberId: id }, first.cookie), claim({ memberId: id }, second.cookie)])
    expect(results.map((res) => res.status).sort()).toEqual([200, 409])
  })

  it('joins as a new member and breaks name clashes with a suffix', async () => {
    await addMember('Ana')
    const first = await loginAs('a1@example.com', 'Ana')
    const second = await loginAs('a2@example.com', 'Ana')
    const one = await claim({ newName: 'Ana' }, first.cookie)
    const two = await claim({ newName: 'ana' }, second.cookie)
    expect(one.status).toBe(201)
    expect(two.status).toBe(201)
    expect((await stateOf(GROUP, first.cookie)).members.map((member) => member.name)).toEqual(['Ana', 'Ana 2', 'ana 3'])
    const long = await loginAs('l@example.com', 'L')
    await claim({ newName: 'x'.repeat(40) }, (await loginAs('l0@example.com', 'L')).cookie)
    await claim({ newName: 'x'.repeat(40) }, long.cookie)
    const names = (await stateOf(GROUP, long.cookie)).members.map((member) => member.name)
    expect(names.filter((name) => name.startsWith('xxxx'))).toEqual(['x'.repeat(40), `${'x'.repeat(38)} 2`])
    expect((await claim({ newName: '   ' }, (await loginAs('z@example.com', 'Z')).cookie)).status).toBe(422)
  })

  it('refuses joining twice, a full group, an archived group and a revoked link', async () => {
    const dona = await owned()
    const token = await inviteToken(dona.id)
    const ana = await loginAs('ana@example.com', 'Ana')
    expect((await post(`/invites/${token}/join`, { newName: 'Ana' }, ana.cookie)).status).toBe(201)
    const twice = await post(`/invites/${token}/join`, { newName: 'Ana' }, ana.cookie)
    expect(await code(twice)).toBe('already_member')

    for (let i = 0; i < 28; i++) await post(`/groups/${dona.id}/members`, { name: `P${i}` }, (await loginAs(ADMIN_EMAIL, 'Admin')).cookie)
    const late = await loginAs('tarde@example.com', 'Tarde')
    const full = await post(`/invites/${token}/join`, { newName: 'Tarde' }, late.cookie)
    expect(full.status).toBe(422)
    expect(await code(full)).toBe('too_many_members')

    await post(`/groups/${dona.id}/archive`, {}, dona.cookie)
    const archived = await post(`/invites/${token}/join`, { newName: 'Tarde' }, late.cookie)
    expect(await code(archived)).toBe('group_archived')
    expect(((await (await api(`/invites/${token}`, {}, late.cookie)).json()) as InvitePreview).archived).toBe(true)
  })

  it('rejects invalid tokens and locks the client after repeated failures', async () => {
    const visitor = await loginAs('v@example.com', 'V')
    for (let i = 0; i < 3; i++) {
      const res = await api(`/invites/${'0'.repeat(48)}`, {}, visitor.cookie)
      expect(res.status).toBe(404)
      expect(await code(res)).toBe('invalid_invite')
    }
    expect((await api('/invites/curto', {}, visitor.cookie)).status).toBe(404)
    const locked = await api(`/invites/${'0'.repeat(48)}`, {}, visitor.cookie)
    expect(locked.status).toBe(429)
    const token = await inviteToken()
    expect((await api(`/invites/${token}`, {}, visitor.cookie)).status).toBe(429)
  })

  it('clears the failure counter after a valid invite', async () => {
    const visitor = await loginAs('v@example.com', 'V')
    await api(`/invites/${'1'.repeat(48)}`, {}, visitor.cookie)
    const token = await inviteToken()
    expect((await api(`/invites/${token}`, {}, visitor.cookie)).status).toBe(200)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_attempts').first<{ n: number }>())!.n).toBe(0)
  })
})

describe('owner actions', () => {
  it('renames and archives, keeping archived groups read-only', async () => {
    const dona = await owned()
    const donaId = (await stateOf(dona.id, dona.cookie)).members[0]!.id
    expect(await (await patch(`/groups/${dona.id}`, { name: ' Nova ' }, dona.cookie)).json()).toEqual({ name: 'Nova' })
    expect((await patch(`/groups/${dona.id}`, { name: ' ' }, dona.cookie)).status).toBe(422)
    const ana = await loginAs('ana@example.com', 'Ana')
    await post(`/invites/${await inviteToken(dona.id)}/join`, { newName: 'Ana' }, ana.cookie)
    expect((await patch(`/groups/${dona.id}`, { name: 'Nome da turma' }, ana.cookie)).status).toBe(200)
    expect((await post(`/groups/${dona.id}/archive`, {}, ana.cookie)).status).toBe(403)

    expect((await post(`/groups/${dona.id}/archive`, {}, dona.cookie)).status).toBe(204)
    const state = await stateOf(dona.id, dona.cookie)
    expect(state.archived).toBe(true)
    expect((await groupsOf(dona.cookie))[0]!.archived).toBe(true)
    for (const res of [
      await post(`/groups/${dona.id}/entries`, expense(donaId, [donaId]), dona.cookie),
      await patch(`/groups/${dona.id}`, { name: 'X' }, dona.cookie),
      await post(`/groups/${dona.id}/invites`, {}, dona.cookie),
      await post(`/groups/${dona.id}/leave`, {}, ana.cookie),
      await patch(`/groups/${dona.id}/members/${donaId}`, { name: 'X' }, dona.cookie),
    ]) {
      expect(res.status).toBe(409)
      expect(await code(res)).toBe('group_archived')
    }
    expect((await post(`/groups/${dona.id}/presence`, {}, dona.cookie)).status).toBe(200)
    expect((await api(`/groups/${dona.id}/export`, {}, dona.cookie)).status).toBe(200)
    expect((await post(`/groups/${dona.id}/unarchive`, {}, ana.cookie)).status).toBe(403)
    expect((await post(`/groups/${dona.id}/unarchive`, {}, dona.cookie)).status).toBe(204)
    expect((await post(`/groups/${dona.id}/entries`, expense(donaId, [donaId]), dona.cookie)).status).toBe(201)
    expect((await stateOf(dona.id, dona.cookie)).archived).toBeUndefined()
  })

  it('removes a member without entries and blocks one with entries', async () => {
    const dona = await owned()
    const donaId = (await stateOf(dona.id, dona.cookie)).members[0]!.id
    const ana = await loginAs('ana@example.com', 'Ana')
    const bia = await loginAs('bia@example.com', 'Bia')
    const anaId = ((await (await post(`/invites/${await inviteToken(dona.id)}/join`, { newName: 'Ana' }, ana.cookie)).json()) as { memberId: string }).memberId
    const biaId = ((await (await post(`/invites/${await inviteToken(dona.id)}/join`, { newName: 'Bia' }, bia.cookie)).json()) as { memberId: string }).memberId
    await api(`/groups/${dona.id}/members/${biaId}/priority`, { method: 'PUT', body: JSON.stringify({ receiverId: anaId }) }, bia.cookie)
    await api(`/groups/${dona.id}/members/${anaId}/priority`, { method: 'PUT', body: JSON.stringify({ receiverId: biaId }) }, ana.cookie)
    await post(`/groups/${dona.id}/entries`, expense(donaId, [donaId, anaId]), dona.cookie)

    expect((await remove(`/groups/${dona.id}/members/${biaId}`, ana.cookie)).status).toBe(403)
    const blocked = await remove(`/groups/${dona.id}/members/${anaId}`, dona.cookie)
    expect(blocked.status).toBe(409)
    expect(await code(blocked)).toBe('member_has_entries')
    expect((await remove(`/groups/${dona.id}/members/${donaId}`, dona.cookie)).status).toBe(409)
    expect((await remove(`/groups/${dona.id}/members/nada`, dona.cookie)).status).toBe(404)
    expect((await remove(`/groups/${dona.id}/members/${biaId}`, dona.cookie)).status).toBe(204)
    const state = await stateOf(dona.id, dona.cookie)
    expect(state.members.map((member) => member.name)).toEqual(['Dona', 'Ana'])
    expect(state.members.find((member) => member.id === anaId)?.priorityReceiverId).toBeUndefined()
    expect((await groupsOf(bia.cookie))).toEqual([])
    const rejoin = await post(`/invites/${await inviteToken(dona.id)}/join`, { newName: 'Bia' }, bia.cookie)
    expect(rejoin.status).toBe(201)
  })

  it('blocks removing a member through another group id', async () => {
    const dona = await owned()
    const other = await owned('outra@example.com', 'Outra', 'Outro')
    const otherMember = (await stateOf(other.id, other.cookie)).members[0]!.id
    expect((await remove(`/groups/${dona.id}/members/${otherMember}`, dona.cookie)).status).toBe(404)
  })
})

describe('leaving a group', () => {
  async function trio() {
    const dona = await owned()
    const donaId = (await stateOf(dona.id, dona.cookie)).members[0]!.id
    const ana = await loginAs('ana@example.com', 'Ana')
    const anaId = ((await (await post(`/invites/${await inviteToken(dona.id)}/join`, { newName: 'Ana' }, ana.cookie)).json()) as { memberId: string }).memberId
    return { dona, donaId, ana, anaId }
  }

  it('lets a member without entries leave', async () => {
    const { dona, ana } = await trio()
    expect((await post(`/groups/${dona.id}/leave`, {}, ana.cookie)).status).toBe(204)
    expect(await groupsOf(ana.cookie)).toEqual([])
    expect((await api(`/groups/${dona.id}/state`, {}, ana.cookie)).status).toBe(404)
  })

  it('asks for a settlement when the member has a balance or entries', async () => {
    const { dona, donaId, ana, anaId } = await trio()
    await post(`/groups/${dona.id}/entries`, expense(donaId, [donaId, anaId]), dona.cookie)
    const withBalance = await post(`/groups/${dona.id}/leave`, {}, ana.cookie)
    expect(withBalance.status).toBe(409)
    expect(((await withBalance.json()) as { error: { message: string } }).error.message).toContain('acerto')
    await post(`/groups/${dona.id}/entries`, { kind: 'payment', amount: 1500, from: anaId, to: donaId, date: '2026-12-04' }, ana.cookie)
    const settled = await post(`/groups/${dona.id}/leave`, {}, ana.cookie)
    expect(settled.status).toBe(409)
    expect(((await settled.json()) as { error: { message: string } }).error.message).toContain('despesas')
  })

  it('lets owners be promoted and demoted, keeping at least one', async () => {
    const { dona, donaId, ana, anaId } = await trio()
    expect((await put(`/groups/${dona.id}/members/${anaId}/owner`, {}, ana.cookie)).status).toBe(403)
    expect((await api(`/groups/${dona.id}/members/${donaId}/owner`, { method: 'DELETE' }, dona.cookie)).status).toBe(409)
    expect((await put(`/groups/${dona.id}/members/${anaId}/owner`, {}, dona.cookie)).status).toBe(204)
    expect((await stateOf(dona.id, dona.cookie)).members.find((m) => m.id === anaId)?.owner).toBe(true)
    expect((await post(`/groups/${dona.id}/leave`, {}, dona.cookie)).status).toBe(204)
    expect((await api(`/groups/${dona.id}/members/${anaId}/owner`, { method: 'DELETE' }, ana.cookie)).status).toBe(409)
  })

  it('does not let the only owner leave and hides non-members', async () => {
    const { dona } = await trio()
    const left = await post(`/groups/${dona.id}/leave`, {}, dona.cookie)
    expect(left.status).toBe(409)
    expect(await code(left)).toBe('owner_cannot_leave')
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    expect((await post(`/groups/${dona.id}/leave`, {}, admin.cookie)).status).toBe(404)
  })
})

describe('account deletion with groups', () => {
  it('turns every membership into an ex-participant and clears ownership', async () => {
    const dona = await owned()
    const token = await inviteToken(dona.id)
    expect((await remove('/me', dona.cookie)).status).toBe(204)
    const rows = await env.DB.prepare('SELECT name, role, user_id FROM members WHERE group_id = ?').bind(dona.id).all<{ name: string; role: string; user_id: string | null }>()
    expect(rows.results[0]).toMatchObject({ role: 'member', user_id: null })
    expect(rows.results[0]!.name).toMatch(/^Ex-participante /)
    expect((await env.DB.prepare('SELECT created_by_user FROM groups WHERE id = ?').bind(dona.id).first<{ created_by_user: string | null }>())!.created_by_user).toBeNull()
    const visitor = await loginAs('v@example.com', 'V')
    const preview = (await (await api(`/invites/${token}`, {}, visitor.cookie)).json()) as InvitePreview
    expect(preview.unclaimed).toHaveLength(1)
  })

  it('renames the account in every group and blocks clashes', async () => {
    const dona = await owned('ana@example.com', 'Ana', 'Um')
    const second = await owned('bia@example.com', 'Bia', 'Dois')
    await post(`/invites/${await inviteToken(second.id)}/join`, { newName: 'Ana' }, dona.cookie)
    expect((await put('/me', { name: 'Ana Paula' }, dona.cookie)).status).toBe(200)
    expect((await stateOf(second.id, second.cookie)).members.map((member) => member.name)).toContain('Ana Paula')
    expect((await put('/me', { name: 'bia' }, dona.cookie)).status).toBe(409)
  })
})

describe('back-office with groups', () => {
  const key = { 'X-Admin-Key': 'chave-admin-de-teste-com-32-caracteres' }

  it('reports totals, lists groups and exports all of them', async () => {
    await owned()
    await addMember('Legado')
    const stats = (await (await api('/admin/stats', { headers: key }, null)).json()) as { groups: number; members: number; entries: number; users: number }
    expect(stats).toMatchObject({ groups: 2, members: 2, entries: 0 })
    const list = (await (await api('/admin/groups', { headers: key }, null)).json()) as { groups: { id: string; members: number }[] }
    expect(list.groups.map((group) => group.id)).toContain(GROUP)
    const exported = (await (await api('/admin/export', { headers: key }, null)).json()) as { groups: GroupState[] }
    expect(exported.groups).toHaveLength(2)
  })

  it('seeds the dedicated seed group by default and rejects unknown groups', async () => {
    const res = await api('/admin/seed/basico', { method: 'PUT', headers: key }, null)
    expect(res.status).toBe(200)
    const group = await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE group_id = 'seed'").first<{ n: number }>()
    expect(group!.n).toBeGreaterThan(0)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE group_id = ?').bind(GROUP).first<{ n: number }>())!.n).toBe(0)
    expect((await api('/admin/seed/basico?group=nada', { method: 'PUT', headers: key }, null)).status).toBe(404)
    expect((await api('/admin/seed', { method: 'DELETE', headers: key }, null)).status).toBe(200)
  })
})
