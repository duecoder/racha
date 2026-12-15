import type { D1Database } from '@cloudflare/workers-types'

export type Env = {
  DB: D1Database
  GROUP_NAME: string
  ADMIN_KEY?: string
  ADMIN_EMAILS?: string
  AUTH_PEPPER?: string
  GOOGLE_CLIENT_ID?: string
  SMTP_USER?: string
  SMTP_PASS?: string
  SEED_ENABLED?: string
}
