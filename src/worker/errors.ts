export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 422 | 500 | 503

export class HttpError extends Error {
  readonly status: ErrorStatus
  readonly code: string
  readonly retryAfter: number | undefined

  constructor(status: ErrorStatus, code: string, message: string, retryAfter?: number) {
    super(message)
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
  }
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } }
}
