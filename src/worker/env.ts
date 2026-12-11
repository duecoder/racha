import type { D1Database } from '@cloudflare/workers-types'

export type Env = {
  DB: D1Database
  GROUP_NAME: string
  GROUP_KEY?: string
  ADMIN_KEY?: string
  SEED_ENABLED?: string
}
