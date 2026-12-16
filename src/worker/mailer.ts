export type Feedback = {
  name: string
  email: string
  message: string
  userAgent: string
}

export type Mailer = {
  sendLoginCode: (to: string, code: string, minutes: number, origin: string) => Promise<void>
  sendFeedback: (to: string[], feedback: Feedback) => Promise<void>
}

export type FeedbackEmail = { subject: string; text: string }

function oneLine(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

export function feedbackEmail(feedback: Feedback): FeedbackEmail {
  const name = oneLine(feedback.name, 40)
  const text = [
    feedback.message,
    '',
    '--',
    `De: ${name} <${oneLine(feedback.email, 254)}>`,
    `Navegador: ${oneLine(feedback.userAgent, 200) || 'desconhecido'}`,
    '',
  ].join('\n')
  return { subject: `[Racha] Feedback de ${name}`, text }
}

export type LoginEmail = { subject: string; text: string; html: string }

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function loginEmail(code: string, minutes: number, origin: string): LoginEmail {
  const safeCode = escapeHtml(code)
  const logo = `${origin}/icon-192.png`
  const text = [
    `Seu código para entrar no Racha: ${code}`,
    '',
    `Ele vale por ${minutes} minutos e só funciona uma vez.`,
    'Se não foi você, é só ignorar este e-mail. Ninguém entra na sua conta sem o código.',
    '',
    'Racha · Divida as despesas do grupo sem confusão.',
    '',
  ].join('\n')
  const html = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <meta name="supported-color-schemes" content="dark light" />
    <title>Seu código do Racha</title>
  </head>
  <body style="margin:0;padding:0;background:#0b0e11;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Seu código de acesso: ${safeCode}. Vale por ${minutes} minutos.&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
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
                    <td style="vertical-align:middle;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:26px;font-weight:900;letter-spacing:3px;color:#eaecef;">RACHA</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td bgcolor="#14181d" style="background:#14181d;border-radius:20px;padding:32px 28px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                <p style="margin:0 0 6px 0;font-size:20px;font-weight:700;color:#eaecef;">Seu código de acesso</p>
                <p style="margin:0 0 24px 0;font-size:15px;line-height:22px;color:#9aa4b2;">Digite este código no Racha para entrar. Ele vale por ${minutes} minutos e só funciona uma vez.</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="center" bgcolor="#1e2329" style="background:#1e2329;border:1px solid #2b3139;border-radius:14px;padding:18px 8px;font-family:'SFMono-Regular',Menlo,Consolas,'Courier New',monospace;font-size:38px;font-weight:700;letter-spacing:12px;color:#fcd535;">${safeCode}</td>
                  </tr>
                </table>
                <p style="margin:24px 0 0 0;font-size:13px;line-height:20px;color:#848e9c;">Se não foi você, é só ignorar este e-mail. Ninguém entra na sua conta sem o código.</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:20px 8px 0 8px;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#5e6673;">Racha · Divida as despesas do grupo sem confusão.</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`
  return { subject: `${code} é o seu código do Racha`, text, html }
}
