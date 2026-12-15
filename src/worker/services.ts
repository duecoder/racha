import type { Env } from './env'
import type { Mailer } from './mailer'
import { createSmtpMailer } from './smtp'

export const services = {
  mailer: (env: Env): Mailer => createSmtpMailer(env),
}
