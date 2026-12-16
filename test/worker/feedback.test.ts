import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feedbackEmail } from '../../src/worker/mailer'
import type { Feedback } from '../../src/worker/mailer'
import { services } from '../../src/worker/services'
import { loginAs, post, resetDb } from './helpers'

let sent: { to: string[]; feedback: Feedback }[] = []
const realMailer = services.mailer
const realAdmins = env.ADMIN_EMAILS

beforeEach(async () => {
  await resetDb()
  sent = []
  env.ADMIN_EMAILS = 'dono@example.com, Outro@Example.com'
  services.mailer = () => ({
    async sendLoginCode() {},
    async sendFeedback(to, feedback) {
      sent.push({ to, feedback })
    },
  })
})

afterEach(() => {
  services.mailer = realMailer
  env.ADMIN_EMAILS = realAdmins
})

describe('feedback', () => {
  it('emails the owner with the account identity', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    const res = await post('/me/feedback', { message: '  Adorei o app  ' }, session.cookie)
    expect(res.status).toBe(204)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.to).toEqual(['dono@example.com', 'outro@example.com'])
    expect(sent[0]!.feedback).toMatchObject({ name: 'Ana', email: 'ana@example.com', message: 'Adorei o app' })
  })

  it('requires a session', async () => {
    expect((await post('/me/feedback', { message: 'oi, tudo bem' }, null)).status).toBe(401)
    expect(sent).toHaveLength(0)
  })

  it('rejects empty, short and long messages', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    expect((await post('/me/feedback', { message: '   ' }, session.cookie)).status).toBe(422)
    expect((await post('/me/feedback', { message: 'oi' }, session.cookie)).status).toBe(422)
    expect((await post('/me/feedback', { message: 'x'.repeat(2001) }, session.cookie)).status).toBe(422)
    expect((await post('/me/feedback', {}, session.cookie)).status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('answers 503 when the no admin is configured', async () => {
    env.ADMIN_EMAILS = ''
    const session = await loginAs('ana@example.com', 'Ana')
    expect((await post('/me/feedback', { message: 'sem destino' }, session.cookie)).status).toBe(503)
  })

  it('limits to three per hour per account', async () => {
    const session = await loginAs('ana@example.com', 'Ana')
    for (let i = 0; i < 3; i += 1) expect((await post('/me/feedback', { message: `mensagem ${i}` }, session.cookie)).status).toBe(204)
    const res = await post('/me/feedback', { message: 'mensagem demais' }, session.cookie)
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('3600')
    const other = await loginAs('bia@example.com', 'Bia')
    expect((await post('/me/feedback', { message: 'outra pessoa' }, other.cookie)).status).toBe(204)
  })

  it('does not count a failed send and reports it', async () => {
    services.mailer = () => ({
      async sendLoginCode() {},
      async sendFeedback() {
        throw new Error('smtp down')
      },
    })
    const session = await loginAs('ana@example.com', 'Ana')
    expect((await post('/me/feedback', { message: 'vai falhar' }, session.cookie)).status).toBe(503)
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM feedback_log').first<{ n: number }>()
    expect(row?.n).toBe(0)
  })

  it('builds a plain text email with reply identity on one line', () => {
    const mail = feedbackEmail({ name: 'Ana\nBcc: x', email: 'ana@example.com', message: 'Oi', userAgent: 'UA' }, 'https://racha.example')
    expect(mail.subject).toBe('[Racha] Feedback de Ana Bcc: x')
    expect(mail.subject).not.toContain('\n')
    expect(mail.text).toContain('Oi')
    expect(mail.text).toContain('Feedback de Ana Bcc: x <ana@example.com>')
  })

  it('renders a branded html part and escapes the message', () => {
    const mail = feedbackEmail({ name: 'Ana', email: 'ana@example.com', message: '<b>oi</b>\nlinha 2', userAgent: 'UA' }, 'https://racha.example')
    expect(mail.html).toContain('src="https://racha.example/icon-192.png"')
    expect(mail.html).toContain('Novo feedback')
    expect(mail.html).toContain('&lt;b&gt;oi&lt;/b&gt;<br />linha 2')
    expect(mail.html).not.toContain('<b>oi</b>')
    expect(mail.html).toContain('mailto:ana@example.com')
  })
})
