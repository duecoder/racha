export type Feedback = {
  name: string
  email: string
  message: string
  userAgent: string
}

export type Mailer = {
  sendLoginCode: (to: string, code: string, minutes: number, origin: string) => Promise<void>
  sendFeedback: (to: string[], feedback: Feedback, origin: string) => Promise<void>
}

export type FeedbackEmail = { subject: string; text: string; html: string }

export type LoginEmail = { subject: string; text: string; html: string }

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function oneLine(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

const FONT = "Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

function shell(title: string, preheader: string, card: string, origin: string): string {
  const logo = `${origin}/icon-192.png`
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <meta name="supported-color-schemes" content="dark light" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:#0b0e11;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b0e11" style="background:#0b0e11;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:460px;">
            <tr>
              <td align="center" style="padding:0 0 20px 0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="padding-right:12px;vertical-align:middle;">
                      <img src="${logo}" width="48" height="48" alt="" style="display:block;border:0;border-radius:12px;" />
                    </td>
                    <td style="vertical-align:middle;font-family:${FONT};font-size:26px;font-weight:900;letter-spacing:3px;color:#eaecef;">RACHA</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td bgcolor="#14181d" style="background:#14181d;border-radius:20px;padding:32px 28px;font-family:${FONT};">
${card}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:20px 8px 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:#5e6673;">Racha · Divida as despesas do grupo sem confusão.</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`
}

export function loginEmail(code: string, minutes: number, origin: string): LoginEmail {
  const safeCode = escapeHtml(code)
  const text = [
    `Seu código para entrar no Racha: ${code}`,
    '',
    `Ele vale por ${minutes} minutos e só funciona uma vez.`,
    'Se não foi você, é só ignorar este e-mail. Ninguém entra na sua conta sem o código.',
    '',
    'Racha · Divida as despesas do grupo sem confusão.',
    '',
  ].join('\n')
  const card = `                <p style="margin:0 0 6px 0;font-size:20px;font-weight:700;color:#eaecef;">Seu código de acesso</p>
                <p style="margin:0 0 24px 0;font-size:15px;line-height:22px;color:#9aa4b2;">Digite este código no Racha para entrar. Ele vale por ${minutes} minutos e só funciona uma vez.</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="center" bgcolor="#1e2329" style="background:#1e2329;border:1px solid #2b3139;border-radius:14px;padding:18px 8px;font-family:'SFMono-Regular',Menlo,Consolas,'Courier New',monospace;font-size:38px;font-weight:700;letter-spacing:12px;color:#fcd535;">${safeCode}</td>
                  </tr>
                </table>
                <p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#848e9c;">Se não foi você, é só ignorar este e-mail. Ninguém entra na sua conta sem o código.</p>`
  const html = shell('Seu código do Racha', `Seu código de acesso: ${code}. Vale por ${minutes} minutos.`, card, origin)
  return { subject: `${code} é o seu código do Racha`, text, html }
}

export function feedbackEmail(feedback: Feedback, origin: string): FeedbackEmail {
  const name = oneLine(feedback.name, 40)
  const email = oneLine(feedback.email, 254)
  const agent = oneLine(feedback.userAgent, 200) || 'desconhecido'
  const text = [`Feedback de ${name} <${email}>`, '', feedback.message, '', '--', `Navegador: ${agent}`, ''].join('\n')
  const message = escapeHtml(feedback.message).replace(/\r?\n/g, '<br />')
  const card = `                <p style="margin:0 0 4px 0;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#fcd535;">Novo feedback</p>
                <p style="margin:0 0 2px 0;font-size:20px;font-weight:700;color:#eaecef;">${escapeHtml(name)}</p>
                <p style="margin:0 0 24px 0;font-size:14px;line-height:20px;color:#9aa4b2;"><a href="mailto:${escapeHtml(email)}" style="color:#9aa4b2;text-decoration:underline;">${escapeHtml(email)}</a></p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td bgcolor="#1e2329" style="background:#1e2329;border:1px solid #2b3139;border-left:3px solid #fcd535;border-radius:14px;padding:18px 18px;font-family:${FONT};font-size:16px;line-height:24px;color:#eaecef;">${message}</td>
                  </tr>
                </table>
                <p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#848e9c;">É só responder este e-mail para falar com ${escapeHtml(name)}.</p>
                <p style="margin:12px 0 0 0;font-size:11px;line-height:16px;color:#5e6673;">${escapeHtml(agent)}</p>`
  const html = shell(`Feedback de ${name}`, oneLine(feedback.message, 90), card, origin)
  return { subject: `[Racha] Feedback de ${name}`, text, html }
}
