import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry, GroupState } from '../../src/shared/contract'
import { ADMIN_EMAIL, addMember, api, loginAs, memberFor, post, put, resetDb } from './helpers'

beforeEach(resetDb)

const PIXEL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD'

const expense = (paidBy: string, memberIds: string[], amount = 3000) => ({
  kind: 'expense',
  description: 'Mercado',
  amount,
  paidBy,
  date: '2026-12-04',
  split: { mode: 'equal', memberIds },
})

async function message(res: Response): Promise<string> {
  return ((await res.json()) as { error: { message: string } }).error.message
}

async function twoPeople() {
  const ana = await memberFor('ana@example.com', 'Ana')
  const bia = await memberFor('bia@example.com', 'Bia')
  return { ana, bia }
}

async function entryOf(cookie: string, id: string): Promise<Entry | undefined> {
  return ((await (await api('/state', {}, cookie)).json()) as GroupState).entries.find((entry) => entry.id === id)
}

describe('entry permissions', () => {
  it('lets only the creator edit and delete an expense', async () => {
    const { ana, bia } = await twoPeople()
    const created = await post('/entries', expense(ana.id, [ana.id, bia.id]), ana.cookie)
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }

    const edit = await put(`/entries/${id}`, expense(ana.id, [ana.id, bia.id], 5000), bia.cookie)
    expect(edit.status).toBe(403)
    expect(await message(edit)).toBe('Você não tem permissão para fazer isso')
    expect((await api(`/entries/${id}`, { method: 'DELETE' }, bia.cookie)).status).toBe(403)
    expect((await put(`/entries/${id}`, expense(ana.id, [ana.id, bia.id], 5000), ana.cookie)).status).toBe(200)
    expect((await api(`/entries/${id}`, { method: 'DELETE' }, ana.cookie)).status).toBe(204)
  })

  it('does not let the payer edit an entry someone else created', async () => {
    const { ana, bia } = await twoPeople()
    const { id } = (await (await post('/entries', expense(ana.id, [ana.id, bia.id]), bia.cookie)).json()) as { id: string }
    expect((await put(`/entries/${id}`, expense(ana.id, [ana.id, bia.id], 5000), ana.cookie)).status).toBe(403)
    expect((await put(`/entries/${id}`, expense(ana.id, [ana.id, bia.id], 5000), bia.cookie)).status).toBe(200)
    expect((await entryOf(ana.cookie, id))?.createdBy).toBe(bia.id)
  })

  it('lets admins edit and delete anything', async () => {
    const { ana, bia } = await twoPeople()
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    const { id } = (await (await post('/entries', expense(ana.id, [ana.id, bia.id]), ana.cookie)).json()) as { id: string }
    expect((await put(`/entries/${id}`, expense(ana.id, [ana.id, bia.id], 5000), admin.cookie)).status).toBe(200)
    expect((await api(`/entries/${id}`, { method: 'DELETE' }, admin.cookie)).status).toBe(204)
  })

  it('applies the same rules to settlements', async () => {
    const { ana, bia } = await twoPeople()
    const payment = { kind: 'payment', amount: 1000, from: ana.id, to: bia.id, date: '2026-12-04' }
    const { id } = (await (await post('/entries', payment, ana.cookie)).json()) as { id: string }
    expect((await put(`/entries/${id}`, { ...payment, amount: 2000 }, bia.cookie)).status).toBe(403)
    expect((await api(`/entries/${id}`, { method: 'DELETE' }, bia.cookie)).status).toBe(403)
    expect((await put(`/entries/${id}`, { ...payment, amount: 2000 }, ana.cookie)).status).toBe(200)
  })

  it('lets the payer edit legacy expenses and the sender edit legacy settlements', async () => {
    const { ana, bia } = await twoPeople()
    const old = await addMember('Antigo')
    const insert = (id: string, kind: string, paidBy: string | null, from: string | null, to: string | null) =>
      env.DB.prepare(
        `INSERT INTO entries (id, kind, description, amount, paid_by, from_id, to_id, split_mode, date, created_at, updated_at, group_id)
         VALUES (?, ?, ?, 3000, ?, ?, ?, ?, '2026-12-01', 'x', 'x', 'g1')`,
      )
        .bind(id, kind, kind === 'expense' ? 'Velho' : null, paidBy, from, to, kind === 'expense' ? 'exact' : null)
        .run()
    await insert('e1', 'expense', ana.id, null, null)
    await env.DB.prepare('INSERT INTO entry_shares (entry_id, member_id, amount) VALUES (?, ?, 3000)').bind('e1', old).run()
    await insert('p1', 'payment', null, ana.id, bia.id)

    expect((await entryOf(ana.cookie, 'e1'))?.canEdit).toBe(true)
    expect((await entryOf(bia.cookie, 'e1'))?.canEdit).toBe(false)
    expect((await entryOf(ana.cookie, 'p1'))?.canEdit).toBe(true)
    expect((await entryOf(bia.cookie, 'p1'))?.canEdit).toBe(false)

    const body = (amount: number) => ({ ...expense(ana.id, [ana.id]), amount })
    expect((await put('/entries/e1', body(4000), bia.cookie)).status).toBe(403)
    expect((await put('/entries/e1', body(4000), ana.cookie)).status).toBe(200)
    expect((await api('/entries/p1', { method: 'DELETE' }, bia.cookie)).status).toBe(403)
    expect((await api('/entries/p1', { method: 'DELETE' }, ana.cookie)).status).toBe(204)
  })

  it('hides the group from accounts without a member', async () => {
    const ana = await memberFor('ana@example.com', 'Ana')
    await env.DB.prepare(
      `INSERT INTO entries (id, kind, description, amount, paid_by, split_mode, date, created_at, updated_at, group_id)
       VALUES ('e1', 'expense', 'Velho', 100, ?, 'exact', '2026-12-01', 'x', 'x', 'g1')`,
    )
      .bind(ana.id)
      .run()
    const stranger = await loginAs('sem-membro@example.com', 'Sem Membro')
    expect((await api('/entries/e1', { method: 'DELETE' }, stranger.cookie)).status).toBe(404)
  })

  it('reports canEdit for each viewer', async () => {
    const { ana, bia } = await twoPeople()
    const { id } = (await (await post('/entries', expense(ana.id, [ana.id, bia.id]), ana.cookie)).json()) as { id: string }
    expect((await entryOf(ana.cookie, id))?.canEdit).toBe(true)
    expect((await entryOf(bia.cookie, id))?.canEdit).toBe(false)
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    expect((await entryOf(admin.cookie, id))?.canEdit).toBe(true)
  })

  it('returns 404 for unknown entries before checking permission', async () => {
    expect((await put('/entries/nada', expense('a', ['a']))).status).toBe(404)
    expect((await api('/entries/nada', { method: 'DELETE' })).status).toBe(404)
  })

  it('protects the receipt like the expense', async () => {
    const { ana, bia } = await twoPeople()
    const { id } = (await (await post('/entries', expense(ana.id, [ana.id, bia.id]), ana.cookie)).json()) as { id: string }
    expect((await put(`/entries/${id}/receipt`, { image: PIXEL }, bia.cookie)).status).toBe(403)
    expect((await put(`/entries/${id}/receipt`, { image: PIXEL }, ana.cookie)).status).toBe(204)
    expect((await api(`/entries/${id}/receipt`, {}, bia.cookie)).status).toBe(200)
    expect((await api(`/entries/${id}/receipt`, { method: 'DELETE' }, bia.cookie)).status).toBe(403)
    expect((await api(`/entries/${id}/receipt`, { method: 'DELETE' }, ana.cookie)).status).toBe(204)
    expect((await put('/entries/nada/receipt', { image: PIXEL }, ana.cookie)).status).toBe(404)
  })
})

describe('member permissions', () => {
  const rename = (id: string, name: string, cookie?: string) =>
    api(`/members/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }, cookie)

  it('lets only the owner rename, change the avatar and set the priority', async () => {
    const { ana, bia } = await twoPeople()
    const denied = await rename(ana.id, 'Outra', bia.cookie)
    expect(denied.status).toBe(403)
    expect(await message(denied)).toBe('Só a própria pessoa pode alterar este perfil')
    expect((await put(`/members/${ana.id}/avatar`, { image: PIXEL }, bia.cookie)).status).toBe(403)
    expect((await api(`/members/${ana.id}/avatar`, { method: 'DELETE' }, bia.cookie)).status).toBe(403)
    expect((await put(`/members/${ana.id}/priority`, { receiverId: bia.id }, bia.cookie)).status).toBe(403)
    expect((await rename(ana.id, 'Ana Paula', ana.cookie)).status).toBe(200)
    expect((await put(`/members/${ana.id}/avatar`, { image: PIXEL }, ana.cookie)).status).toBe(204)
    expect((await put(`/members/${ana.id}/priority`, { receiverId: bia.id }, ana.cookie)).status).toBe(204)
  })

  it('lets only admins edit members that nobody owns yet', async () => {
    const free = await addMember('Livre')
    const ana = await memberFor('ana@example.com', 'Ana')
    expect((await rename(free, 'Livre 2', ana.cookie)).status).toBe(403)
    expect((await rename(free, 'Livre 2')).status).toBe(200)
  })

  it('lets admins edit anyone and reports canEdit', async () => {
    const { ana, bia } = await twoPeople()
    const admin = await loginAs(ADMIN_EMAIL, 'Admin')
    expect((await rename(ana.id, 'Por Admin', admin.cookie)).status).toBe(200)
    const asBia = ((await (await api('/state', {}, bia.cookie)).json()) as GroupState).members
    expect(asBia.find((member) => member.id === ana.id)?.canEdit).toBe(false)
    expect(asBia.find((member) => member.id === bia.id)?.canEdit).toBe(true)
    const asAdmin = ((await (await api('/state', {}, admin.cookie)).json()) as GroupState).members
    expect(asAdmin.every((member) => member.canEdit)).toBe(true)
  })

  it('returns 404 for unknown members', async () => {
    expect((await rename('nada', 'X')).status).toBe(404)
    expect((await put('/members/nada/avatar', { image: PIXEL })).status).toBe(404)
  })

  it('does not expose account ids or e-mails in the state', async () => {
    const { ana } = await twoPeople()
    const text = await (await api('/state', {}, ana.cookie)).text()
    expect(text).not.toContain('@example.com')
    expect(text).not.toContain(ana.userId)
  })
})
