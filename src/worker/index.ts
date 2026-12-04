import { Hono } from 'hono'
import type { Env } from './env'

const app = new Hono<{ Bindings: Env }>().basePath('/api')

app.all('*', (c) => c.json({ error: { code: 'not_implemented', message: 'Em construção' } }, 501))

export default app
