export type Mailer = {
  sendLoginCode: (to: string, code: string, minutes: number) => Promise<void>
}

export function loginEmail(code: string, minutes: number): { subject: string; text: string } {
  return {
    subject: `${code} é o seu código do Racha`,
    text: `Seu código para entrar no Racha: ${code}\n\nEle vale por ${minutes} minutos. Se não foi você, ignore este e-mail.\n`,
  }
}
