import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { LIMITS } from '../shared/contract'
import type { InviteCreated, InvitePreview, JoinInput } from '../shared/contract'
import { clearFailures, clientId, readAttempt, recordFailure } from './attempts'
import { tooManyAttempts } from './auth'
import { syncPhotos } from './avatars'
import { openText, randomToken, sealText, sha256Hex } from './crypto'
import { countMembers, insertMember, isUniqueViolation, loadAll } from './db'
import { computeBalances } from '../shared/balances'
import { HttpError } from './errors'
import {
  claimMember,
  countRecentGroups,
  countUserGroups,
  createGroup,
  createInvite,
  createJoinedMember,
  findGroup,
  findGroupMember,
  countOwners,
  findInviteGroup,
  findInviteSealed,
  findMembership,
  listGroups,
  listInvites,
  removeMember,
  renameGroup,
  revokeInvite,
  setArchived,
  setGroupAvatar,
  setMemberRole,
  uniqueMemberName,
  unclaimedMembers,
} from './groups'
import { avatarSchema, groupSchema, inviteSchema, joinSchema, memberSchema } from './schemas'
import { authOf, ctxOf, requireAuth, viewerOf } from './session'
import type { AppEnv } from './session'
import { cleanName, json } from './validate'

function forbidden(message = 'Só o dono do grupo pode fazer isso'): HttpError {
  return new HttpError(403, 'forbidden', message)
}

function assertMember(c: Parameters<typeof ctxOf>[0]): void {
  const { viewer } = ctxOf(c)
  if (viewer.memberId === null && !viewer.isAdmin) throw forbidden('Só quem está no grupo pode fazer isso')
}

function assertManager(c: Parameters<typeof ctxOf>[0]): void {
  const { isOwner, viewer } = ctxOf(c)
  if (!isOwner && !viewer.isAdmin) throw forbidden()
}

export const groupAccess = createMiddleware<AppEnv>(async (c, next) => {
  const auth = authOf(c)
  const groupId = c.req.param('gid') ?? ''
  const [group, membership] = await Promise.all([findGroup(c.env.DB, groupId), findMembership(c.env.DB, groupId, auth.userId)])
  if (!group || (!membership && !auth.isAdmin)) throw new HttpError(404, 'not_found', 'Grupo não encontrado')
  const archived = group.archived_at !== null
  c.set('ctx', {
    group: { id: group.id, name: group.name, currency: group.currency, archived },
    viewer: { userId: auth.userId, memberId: membership?.id ?? null, isAdmin: auth.isAdmin },
    isOwner: membership?.role === 'owner',
  })
  const open = c.req.method === 'GET' || c.req.method === 'HEAD' || /\/(?:unarchive|presence)$/.test(c.req.path)
  if (archived && !open) throw new HttpError(409, 'group_archived', 'Este grupo está arquivado e só pode ser lido')
  await next()
})

export const manageRoutes = new Hono<AppEnv>()

manageRoutes.patch('/', json(groupSchema), async (c) => {
  assertMember(c)
  const name = cleanName(c.req.valid('json').name)
  await renameGroup(c.env.DB, ctxOf(c).group.id, name)
  return c.json({ name })
})

manageRoutes.put('/avatar', json(avatarSchema), async (c) => {
  assertMember(c)
  await setGroupAvatar(c.env.DB, ctxOf(c).group.id, c.req.valid('json').image)
  await syncPhotos(c.env.DB, ctxOf(c).group.id, c.req.valid('json'))
  return c.body(null, 204)
})

manageRoutes.delete('/avatar', async (c) => {
  assertMember(c)
  await setGroupAvatar(c.env.DB, ctxOf(c).group.id, null)
  await syncPhotos(c.env.DB)
  return c.body(null, 204)
})

manageRoutes.post('/archive', async (c) => {
  assertManager(c)
  await setArchived(c.env.DB, ctxOf(c).group.id, new Date().toISOString())
  return c.body(null, 204)
})

manageRoutes.post('/unarchive', async (c) => {
  assertManager(c)
  await setArchived(c.env.DB, ctxOf(c).group.id, null)
  return c.body(null, 204)
})

function sealSecret(c: Parameters<typeof ctxOf>[0]): string | null {
  const pepper = c.env.AUTH_PEPPER
  return pepper && pepper.length >= LIMITS.pepperMinLength ? pepper : null
}

manageRoutes.post('/invites', json(inviteSchema), async (c) => {
  assertMember(c)
  const token = randomToken(24)
  const label = (c.req.valid('json').label ?? '').trim().replace(/\s+/g, ' ').slice(0, LIMITS.inviteLabelMax)
  const secret = sealSecret(c)
  const created = await createInvite(
    c.env.DB,
    ctxOf(c).group.id,
    viewerOf(c).userId,
    await sha256Hex(token),
    new Date().toISOString(),
    label === '' ? null : label,
    secret ? await sealText(secret, token) : null,
  )
  if (created === 'limit') {
    throw new HttpError(422, 'too_many_invites', `O grupo aceita até ${LIMITS.maxActiveInvites} convites ativos. Revogue algum antes.`)
  }
  const body: InviteCreated = { ...created, token }
  return c.json(body, 201)
})

manageRoutes.get('/invites', async (c) => {
  assertMember(c)
  return c.json({ invites: await listInvites(c.env.DB, ctxOf(c).group.id) })
})

manageRoutes.get('/invites/:id/link', async (c) => {
  assertMember(c)
  const secret = sealSecret(c)
  const sealed = await findInviteSealed(c.env.DB, ctxOf(c).group.id, c.req.param('id'))
  const token = secret && sealed ? await openText(secret, sealed) : null
  if (!token) throw new HttpError(404, 'not_found', 'Esse convite foi criado antes e o link não pode ser recuperado. Gere um novo.')
  return c.json({ token })
})

manageRoutes.delete('/invites/:id', async (c) => {
  assertMember(c)
  if (!(await revokeInvite(c.env.DB, ctxOf(c).group.id, c.req.param('id'), new Date().toISOString()))) {
    throw new HttpError(404, 'not_found', 'Convite não encontrado')
  }
  return c.body(null, 204)
})

manageRoutes.post('/members', json(memberSchema), async (c) => {
  if (!viewerOf(c).isAdmin) throw forbidden('Para entrar no grupo, use o link de convite')
  const name = cleanName(c.req.valid('json').name)
  const groupId = ctxOf(c).group.id
  if ((await countMembers(c.env.DB, groupId)) >= LIMITS.maxMembers) {
    throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  }
  const member = { id: crypto.randomUUID(), name }
  try {
    await insertMember(c.env.DB, groupId, member, new Date().toISOString())
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome')
    throw error
  }
  return c.json(member, 201)
})

manageRoutes.put('/members/:id/owner', async (c) => {
  assertManager(c)
  const groupId = ctxOf(c).group.id
  const target = await findGroupMember(c.env.DB, groupId, c.req.param('id'))
  if (!target) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  if (target.user_id === null) throw new HttpError(409, 'needs_account', 'Só quem já entrou com a própria conta pode virar dono')
  await setMemberRole(c.env.DB, groupId, target.id, 'owner')
  return c.body(null, 204)
})

manageRoutes.delete('/members/:id/owner', async (c) => {
  assertManager(c)
  const groupId = ctxOf(c).group.id
  const target = await findGroupMember(c.env.DB, groupId, c.req.param('id'))
  if (!target) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  if (target.role !== 'owner') throw new HttpError(409, 'not_owner', 'Essa pessoa não é dona do grupo')
  if ((await countOwners(c.env.DB, groupId)) <= 1) throw new HttpError(409, 'last_owner', 'O grupo precisa de pelo menos um dono. Torne outra pessoa dona antes.')
  await setMemberRole(c.env.DB, groupId, target.id, 'member')
  return c.body(null, 204)
})

manageRoutes.delete('/members/:id', async (c) => {
  assertManager(c)
  const groupId = ctxOf(c).group.id
  const id = c.req.param('id')
  const target = await findGroupMember(c.env.DB, groupId, id)
  if (!target) throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
  if (target.role === 'owner') throw new HttpError(409, 'cannot_remove_owner', 'O dono não pode ser removido. Arquive o grupo, se for o caso.')
  if (!(await removeMember(c.env.DB, groupId, id))) {
    throw new HttpError(409, 'member_has_entries', 'Essa pessoa tem despesas ou acertos no grupo e não pode ser removida.')
  }
  return c.body(null, 204)
})

manageRoutes.post('/leave', async (c) => {
  const groupId = ctxOf(c).group.id
  const memberId = viewerOf(c).memberId
  if (!memberId) throw new HttpError(404, 'not_found', 'Você não faz parte deste grupo')
  if (ctxOf(c).isOwner && (await countOwners(c.env.DB, groupId)) <= 1) {
    throw new HttpError(409, 'owner_cannot_leave', 'Você é o único dono. Torne outra pessoa dona antes de sair, ou arquive o grupo.')
  }
  if (!(await removeMember(c.env.DB, groupId, memberId))) {
    const { members, entries } = await loadAll(c.env.DB, groupId)
    const net = computeBalances(members, entries).find((balance) => balance.memberId === memberId)?.net ?? 0
    throw new HttpError(
      409,
      'member_has_entries',
      net === 0
        ? 'Você tem despesas ou acertos neste grupo e não pode sair.'
        : 'Você ainda tem saldo neste grupo. Faça o acerto antes de sair.',
    )
  }
  return c.body(null, 204)
})

export const groupsRoutes = new Hono<AppEnv>()

groupsRoutes.get('/', async (c) => c.json({ groups: await listGroups(c.env.DB, authOf(c).userId) }))

groupsRoutes.post('/', json(groupSchema), async (c) => {
  const auth = authOf(c)
  const body = c.req.valid('json')
  const name = cleanName(body.name)
  const now = new Date()
  if ((await countRecentGroups(c.env.DB, auth.userId, new Date(now.getTime() - 3600_000).toISOString())) >= LIMITS.groupCreatesPerHour) {
    throw new HttpError(429, 'too_many_groups', 'Você criou grupos demais em pouco tempo. Tente de novo mais tarde.', 3600)
  }
  if ((await countUserGroups(c.env.DB, auth.userId)) >= LIMITS.maxGroupsPerUser) {
    throw new HttpError(422, 'too_many_groups', `Você pode estar em até ${LIMITS.maxGroupsPerUser} grupos`)
  }
  const memberName = body.memberName === undefined ? auth.name.trim().slice(0, LIMITS.nameMax) || 'Pessoa' : cleanName(body.memberName)
  const id = await createGroup(c.env.DB, auth.userId, name, memberName, now.toISOString())
  const summary = (await listGroups(c.env.DB, auth.userId)).find((group) => group.id === id)
  return c.json(summary, 201)
})

export const invitesRoutes = new Hono<AppEnv>()

invitesRoutes.use('*', requireAuth)

async function resolveInvite(c: Parameters<typeof ctxOf>[0]) {
  const token = c.req.param('token') ?? ''
  const db = c.env.DB
  const now = Math.floor(Date.now() / 1000)
  const client = await clientId(c.req.raw, `invite:${c.env.AUTH_PEPPER ?? ''}`)
  const attempt = await readAttempt(db, client, now)
  if (attempt.lockedFor > 0) throw tooManyAttempts(attempt.lockedFor)
  const target = /^[0-9a-f]{48}$/.test(token) ? await findInviteGroup(db, await sha256Hex(token)) : null
  if (!target) {
    const lockedFor = await recordFailure(db, client, now)
    if (lockedFor > 0) throw tooManyAttempts(lockedFor)
    throw new HttpError(404, 'invalid_invite', 'Convite inválido ou revogado')
  }
  if (attempt.tracked) await clearFailures(db, client)
  return target
}

invitesRoutes.get('/:token', async (c) => {
  const target = await resolveInvite(c)
  const mine = await findMembership(c.env.DB, target.id, authOf(c).userId)
  const body: InvitePreview = {
    groupName: target.name,
    members: await countMembers(c.env.DB, target.id),
    archived: target.archived_at !== null,
    memberGroupId: mine ? target.id : null,
    unclaimed: await unclaimedMembers(c.env.DB, target.id),
  }
  return c.json(body)
})

invitesRoutes.post('/:token/join', json(joinSchema), async (c) => {
  const auth = authOf(c)
  const input: JoinInput = c.req.valid('json')
  const target = await resolveInvite(c)
  const db = c.env.DB
  if (target.archived_at !== null) throw new HttpError(409, 'group_archived', 'Este grupo está arquivado e não aceita novas pessoas')
  if (await findMembership(db, target.id, auth.userId)) {
    throw new HttpError(409, 'already_member', 'Você já faz parte deste grupo')
  }
  if ((await countUserGroups(db, auth.userId)) >= LIMITS.maxGroupsPerUser) {
    throw new HttpError(422, 'too_many_groups', `Você pode estar em até ${LIMITS.maxGroupsPerUser} grupos`)
  }
  if ('memberId' in input) {
    const result = await claimMember(db, target.id, auth.userId, input.memberId)
    if (result === 'missing') throw new HttpError(404, 'not_found', 'Pessoa não encontrada')
    if (result === 'taken') throw new HttpError(409, 'member_taken', 'Essa pessoa já pertence a outra conta')
    if (result === 'has_member') throw new HttpError(409, 'already_member', 'Você já faz parte deste grupo')
    return c.json({ groupId: target.id, memberId: input.memberId })
  }
  const base = cleanName(input.newName)
  if ((await countMembers(db, target.id)) >= LIMITS.maxMembers) {
    throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  }
  const name = await uniqueMemberName(db, target.id, base)
  let id: string | 'has_member' | 'full'
  try {
    id = await createJoinedMember(db, target.id, auth.userId, name, new Date().toISOString())
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'duplicate_name', 'Já existe uma pessoa com esse nome. Tente de novo.')
    throw error
  }
  if (id === 'has_member') throw new HttpError(409, 'already_member', 'Você já faz parte deste grupo')
  if (id === 'full') throw new HttpError(422, 'too_many_members', `O grupo aceita até ${LIMITS.maxMembers} pessoas`)
  return c.json({ groupId: target.id, memberId: id }, 201)
})
