import { WorkerMailer } from 'worker-mailer'
import type { Env } from './env'
import { HttpError } from './errors'
import type { Mailer } from './mailer'
import { feedbackEmail, loginEmail } from './mailer'

export function createSmtpMailer(env: Env): Mailer {
  const user = env.SMTP_USER
  const pass = env.SMTP_PASS
  if (!user || !pass) {
    console.error('SMTP_USER ou SMTP_PASS ausente; não dá para enviar e-mails')
    throw new HttpError(503, 'not_configured', 'O envio de e-mail ainda não foi configurado')
  }
  const server = { host: 'smtp.gmail.com', port: 465, secure: true, startTls: false, authType: 'plain', credentials: { username: user, password: pass } } as const
  return {
    async sendFeedback(to, feedback, origin) {
      const { subject, text, html } = feedbackEmail(feedback, origin)
      await WorkerMailer.send(server, {
        from: { name: 'Racha', email: user },
        to,
        reply: { name: feedback.name, email: feedback.email },
        subject,
        text,
        html,
        headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
      })
    },
    async sendLoginCode(to, code, minutes, origin) {
      const { subject, text, html } = loginEmail(code, minutes, origin)
      await WorkerMailer.send(
        server,
        {
          from: { name: 'Racha', email: user },
          to,
          subject,
          text,
          html,
          headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
        },
      )
    },
  }
}
