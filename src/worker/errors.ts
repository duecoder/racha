export type ErrorStatus = 400 | 401 | 404 | 409 | 413 | 422 | 500 | 503

export class HttpError extends Error {
  readonly status: ErrorStatus
  readonly code: string

  constructor(status: ErrorStatus, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } }
}
