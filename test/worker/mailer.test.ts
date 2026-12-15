import { describe, expect, it } from 'vitest'
import { loginEmail } from '../../src/worker/mailer'

describe('login email', () => {
  it('has a subject with the code, a plain text part and a branded html part', () => {
    const mail = loginEmail('123456', 10, 'https://racha.example')
    expect(mail.subject).toBe('123456 é o seu código do Racha')
    expect(mail.text).toContain('123456')
    expect(mail.text).toContain('10 minutos')
    expect(mail.html).toContain('123456')
    expect(mail.html).toContain('10 minutos')
    expect(mail.html).toContain('src="https://racha.example/icon-192.png"')
    expect(mail.html).toContain('RACHA')
    expect(mail.html).not.toContain('<script')
  })

  it('escapes html in the code', () => {
    const mail = loginEmail('<b>1</b>', 5, 'https://racha.example')
    expect(mail.html).not.toContain('<b>1</b>')
    expect(mail.html).toContain('&lt;b&gt;1&lt;/b&gt;')
  })
})
