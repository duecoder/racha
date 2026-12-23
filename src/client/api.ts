import type { AvatarUpload, ShoppingBillInput, ShoppingBillResult, ShoppingEvent, ShoppingEventInput, ShoppingItem, ShoppingItemInput, ShoppingList, ShoppingListInput, ShoppingPurchase, ShoppingPurchaseInput, ShoppingState, AdminGroup, AdminLock, AdminShoppingGroup, AdminShoppingItem, AdminUser, Entry, EntryInput, GroupState, GroupSummary, InviteCreated, InviteInfo, InvitePreview, JoinInput, MeResponse, Member, OverviewResponse } from '../shared/contract'

export class ApiFailure extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function isStale(error: unknown): boolean {
  return error instanceof ApiFailure && (error.status === 404 || error.status === 409)
}

let currentGroup = ''

export function setApiGroup(id: string | null): void {
  currentGroup = id ?? ''
}

function g(path: string): string {
  return `/groups/${encodeURIComponent(currentGroup)}${path}`
}

let onUnauthorized: () => void = () => undefined

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'X-Requested-With': 'racha' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiFailure(0, 'network', 'Sem conexão. Confira a internet e tente de novo.')
  }
  if (response.ok) return response

  let code = 'error'
  let message = 'Algo deu errado. Tente de novo.'
  try {
    const data = (await response.json()) as { error?: { code?: string; message?: string } }
    code = data.error?.code ?? code
    message = data.error?.message ?? message
  } catch {
    code = 'error'
  }
  if (response.status === 401 && !path.startsWith('/auth/')) onUnauthorized()
  throw new ApiFailure(response.status, code, message)
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await send(method, path, body)
  return (await response.json()) as T
}

export const backoffice = {
  overview: (range: string) => json<OverviewResponse>('GET', `/backoffice/overview?range=${encodeURIComponent(range)}`),
  users: (q: string) => json<{ users: AdminUser[]; total: number }>('GET', `/backoffice/users?q=${encodeURIComponent(q)}`),
  signOut: (id: string) => json<{ revoked: number }>('POST', `/backoffice/users/${encodeURIComponent(id)}/signout`, {}),
  addToGroup: (id: string, groupId: string, memberId?: string) => json<{ groupId: string; memberId: string; name: string }>('POST', `/backoffice/users/${encodeURIComponent(id)}/groups`, memberId ? { groupId, memberId } : { groupId }),
  deleteUser: async (id: string) => {
    await send('DELETE', `/backoffice/users/${encodeURIComponent(id)}`)
  },
  groups: () => json<{ groups: AdminGroup[] }>('GET', '/backoffice/groups'),
  deleteGroup: async (id: string) => {
    await send('DELETE', `/backoffice/groups/${encodeURIComponent(id)}`)
  },
  restoreGroup: async (id: string) => {
    await send('POST', `/backoffice/groups/${encodeURIComponent(id)}/restore`, {})
  },
  archiveGroup: async (id: string, archive: boolean) => {
    await send('POST', `/backoffice/groups/${encodeURIComponent(id)}/${archive ? 'archive' : 'unarchive'}`, {})
  },
  shopping: () => json<{ groups: AdminShoppingGroup[] }>('GET', '/backoffice/shopping'),
  deleteShopping: async (kind: 'events' | 'lists', id: string) => {
    await send('DELETE', `/backoffice/shopping/${kind}/${encodeURIComponent(id)}`)
  },
  shoppingItems: (listId: string) => json<{ items: AdminShoppingItem[] }>('GET', `/backoffice/shopping/lists/${encodeURIComponent(listId)}/items`),
  archiveShopping: async (kind: 'events' | 'lists', id: string, archive: boolean) => {
    await send('POST', `/backoffice/shopping/${kind}/${encodeURIComponent(id)}/${archive ? 'archive' : 'unarchive'}`, {})
  },
  moveShoppingList: async (listId: string, eventId: string | null) => {
    await send('PUT', `/backoffice/shopping/lists/${encodeURIComponent(listId)}/event`, { eventId })
  },
  restoreShopping: async (kind: 'events' | 'lists', id: string) => {
    await send('POST', `/backoffice/shopping/${kind}/${encodeURIComponent(id)}/restore`, {})
  },
  locks: () => json<{ clients: AdminLock[] }>('GET', '/backoffice/locks'),
  releaseLocks: () => json<{ released: number }>('DELETE', '/backoffice/locks'),
}

export const api = {
  me: () => json<MeResponse>('GET', '/auth/me'),
  googleLogin: (credential: string) => json<MeResponse>('POST', '/auth/google', { credential }),
  otpRequest: (email: string) => json<{ ok: true; resendIn: number; expiresIn: number }>('POST', '/auth/otp/request', { email }),
  otpVerify: (email: string, code: string) => json<MeResponse>('POST', '/auth/otp/verify', { email, code }),
  logout: async () => {
    await send('POST', '/auth/logout', {})
  },
  updateProfile: (name: string) => json<{ name: string }>('PUT', '/me', { name }),
  sendFeedback: async (message: string) => {
    await send('POST', '/me/feedback', { message })
  },
  completeOnboarding: async (name: string, pixKey: string | null) => {
    await send('POST', '/me/onboarding', { name, pixKey })
  },
  setMyPix: (pixKey: string | null) => json<{ pixKey: string | null }>('PUT', '/me/pix', { pixKey }),
  setMyAvatar: async (photo: AvatarUpload) => {
    await send('PUT', '/me/avatar', photo)
  },
  removeMyAvatar: async () => {
    await send('DELETE', '/me/avatar')
  },
  useGooglePhoto: async () => {
    await send('POST', '/me/avatar/google', {})
  },
  deleteAccount: async () => {
    await send('DELETE', '/me')
  },
  groups: async () => (await json<{ groups: GroupSummary[] }>('GET', '/groups')).groups,
  createGroup: (name: string, memberName: string) => json<GroupSummary>('POST', '/groups', { name, memberName }),
  invitePreview: (token: string) => json<InvitePreview>('GET', `/invites/${token}`),
  joinInvite: (token: string, input: JoinInput) => json<{ groupId: string; memberId: string }>('POST', `/invites/${token}/join`, input),
  setGroupAvatar: async (photo: AvatarUpload) => {
    await send('PUT', g('/avatar'), photo)
  },
  removeGroupAvatar: async () => {
    await send('DELETE', g('/avatar'))
  },
  makeOwner: async (id: string) => {
    await send('PUT', g(`/members/${id}/owner`), {})
  },
  removeOwner: async (id: string) => {
    await send('DELETE', g(`/members/${id}/owner`))
  },
  renameGroup: (name: string) => json<{ name: string }>('PATCH', g(''), { name }),
  archiveGroup: async () => {
    await send('POST', g('/archive'), {})
  },
  unarchiveGroup: async () => {
    await send('POST', g('/unarchive'), {})
  },
  createInvite: (label: string) => json<InviteCreated>('POST', g('/invites'), label.trim() === '' ? {} : { label: label.trim() }),
  inviteLink: async (id: string) => (await json<{ token: string }>('GET', g(`/invites/${id}/link`))).token,
  listInvites: async () => (await json<{ invites: InviteInfo[] }>('GET', g('/invites'))).invites,
  revokeInvite: async (id: string) => {
    await send('DELETE', g(`/invites/${id}`))
  },
  removeMember: async (id: string) => {
    await send('DELETE', g(`/members/${id}`))
  },
  leaveGroup: async () => {
    await send('POST', g('/leave'), {})
  },
  state: () => json<GroupState>('GET', g('/state')),
  shopping: () => json<ShoppingState>('GET', g('/shopping')),
  createShoppingEvent: (input: ShoppingEventInput) => json<ShoppingEvent>('POST', g('/shopping/events'), input),
  updateShoppingEvent: (id: string, input: ShoppingEventInput) => json<ShoppingEvent>('PATCH', g(`/shopping/events/${id}`), input),
  archiveShoppingEvent: async (id: string, archive: boolean) => {
    await send('POST', g(`/shopping/events/${id}/${archive ? 'archive' : 'unarchive'}`), {})
  },
  deleteShoppingEvent: async (id: string) => {
    await send('DELETE', g(`/shopping/events/${id}`))
  },
  createShoppingList: (input: ShoppingListInput) => json<ShoppingList>('POST', g('/shopping/lists'), input),
  updateShoppingList: (id: string, input: ShoppingListInput) => json<ShoppingList>('PATCH', g(`/shopping/lists/${id}`), input),
  archiveShoppingList: async (id: string, archive: boolean) => {
    await send('POST', g(`/shopping/lists/${id}/${archive ? 'archive' : 'unarchive'}`), {})
  },
  deleteShoppingList: async (id: string) => {
    await send('DELETE', g(`/shopping/lists/${id}`))
  },
  duplicateShoppingList: (id: string, name?: string) => json<ShoppingList>('POST', g(`/shopping/lists/${id}/duplicate`), name ? { name } : {}),
  createShoppingItem: (listId: string, input: ShoppingItemInput) => json<ShoppingItem>('POST', g(`/shopping/lists/${listId}/items`), input),
  updateShoppingItem: (id: string, input: Partial<ShoppingItemInput> & { listId?: string }) => json<ShoppingItem>('PATCH', g(`/shopping/items/${id}`), input),
  deleteShoppingItem: async (id: string) => {
    await send('DELETE', g(`/shopping/items/${id}`))
  },
  assumeShoppingItem: async (id: string) => {
    await send('PUT', g(`/shopping/items/${id}/assignees/me`), {})
  },
  leaveShoppingItem: async (id: string) => {
    await send('DELETE', g(`/shopping/items/${id}/assignees/me`))
  },
  createShoppingPurchase: (id: string, itemId: string, input: ShoppingPurchaseInput) => json<ShoppingPurchase>('POST', g(`/shopping/items/${itemId}/purchases`), { ...input, id }),
  updateShoppingPurchase: (id: string, input: ShoppingPurchaseInput) => json<ShoppingPurchase>('PATCH', g(`/shopping/purchases/${id}`), input),
  deleteShoppingPurchase: async (id: string) => {
    await send('DELETE', g(`/shopping/purchases/${id}`))
  },
  billShoppingList: (id: string, input: ShoppingBillInput) => json<ShoppingBillResult>('POST', g(`/shopping/lists/${id}/bill`), input),
  applyShoppingTemplate: (key: string) => json<{ eventId: string }>('POST', g(`/shopping/templates/${key}`), {}),
  renameMember: (id: string, name: string) => json<Member>('PATCH', g(`/members/${id}`), { name }),
  setAvatar: async (id: string, photo: AvatarUpload) => {
    await send('PUT', g(`/members/${id}/avatar`), photo)
  },
  removeAvatar: async (id: string) => {
    await send('DELETE', g(`/members/${id}/avatar`))
  },
  setReceipt: async (id: string, image: string) => {
    await send('PUT', g(`/entries/${id}/receipt`), { image })
  },
  removeReceipt: async (id: string) => {
    await send('DELETE', g(`/entries/${id}/receipt`))
  },
  getReceipt: async (id: string) => (await json<{ image: string }>('GET', g(`/entries/${id}/receipt`))).image,
  setPriority: async (id: string, receiverId: string | null) => {
    await send('PUT', g(`/members/${id}/priority`), { receiverId })
  },
  presence: () => json<{ online: string[] }>('POST', g('/presence'), {}),
  createEntry: (id: string, input: EntryInput) => json<Entry>('POST', g('/entries'), { ...input, id }),
  updateEntry: (id: string, input: EntryInput) => json<Entry>('PUT', g(`/entries/${id}`), input),
  deleteEntry: async (id: string) => {
    await send('DELETE', g(`/entries/${id}`))
  },
  exportBlob: async () => {
    const response = await send('GET', g('/export'))
    return response.blob()
  },
}
