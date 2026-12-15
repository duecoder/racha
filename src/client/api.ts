import type { Entry, EntryInput, GroupState, MeResponse, Member } from '../shared/contract'

export class ApiFailure extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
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

export const api = {
  me: () => json<MeResponse>('GET', '/auth/me'),
  googleLogin: (credential: string) => json<MeResponse>('POST', '/auth/google', { credential }),
  otpRequest: (email: string) => json<{ ok: true; resendIn: number; expiresIn: number }>('POST', '/auth/otp/request', { email }),
  otpVerify: (email: string, code: string) => json<MeResponse>('POST', '/auth/otp/verify', { email, code }),
  logout: async () => {
    await send('POST', '/auth/logout', {})
  },
  claim: (input: { memberId: string } | { newName: string }) => json<{ memberId: string }>('POST', '/me/claim', input),
  updateProfile: (name: string) => json<{ name: string }>('PUT', '/me', { name }),
  setMyAvatar: async (image: string) => {
    await send('PUT', '/me/avatar', { image })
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
  state: () => json<GroupState>('GET', '/state'),
  addMember: (name: string) => json<Member>('POST', '/members', { name }),
  renameMember: (id: string, name: string) => json<Member>('PATCH', `/members/${id}`, { name }),
  setAvatar: async (id: string, image: string) => {
    await send('PUT', `/members/${id}/avatar`, { image })
  },
  removeAvatar: async (id: string) => {
    await send('DELETE', `/members/${id}/avatar`)
  },
  setReceipt: async (id: string, image: string) => {
    await send('PUT', `/entries/${id}/receipt`, { image })
  },
  removeReceipt: async (id: string) => {
    await send('DELETE', `/entries/${id}/receipt`)
  },
  getReceipt: async (id: string) => (await json<{ image: string }>('GET', `/entries/${id}/receipt`)).image,
  setPriority: async (id: string, receiverId: string | null) => {
    await send('PUT', `/members/${id}/priority`, { receiverId })
  },
  presence: () => json<{ online: string[] }>('POST', '/presence', {}),
  createEntry: (input: EntryInput) => json<Entry>('POST', '/entries', input),
  updateEntry: (id: string, input: EntryInput) => json<Entry>('PUT', `/entries/${id}`, input),
  deleteEntry: async (id: string) => {
    await send('DELETE', `/entries/${id}`)
  },
  exportBlob: async () => {
    const response = await send('GET', '/export')
    return response.blob()
  },
}
