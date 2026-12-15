import { describe, expect, it } from 'vitest'
import { crc16, formatPixKey, isValidCnpj, isValidCpf, normalizePixKey, pixCopyPaste, pixKindOf } from '../../src/shared/pix'

describe('pix key', () => {
  it('accepts CPF with or without mask', () => {
    expect(normalizePixKey('529.982.247-25')).toEqual({ key: '52998224725', kind: 'cpf' })
    expect(normalizePixKey('52998224725')).toEqual({ key: '52998224725', kind: 'cpf' })
    expect(isValidCpf('11111111111')).toBe(false)
    expect(isValidCpf('52998224726')).toBe(false)
  })

  it('accepts numeric and alphanumeric CNPJ', () => {
    expect(normalizePixKey('11.222.333/0001-81')).toEqual({ key: '11222333000181', kind: 'cnpj' })
    expect(isValidCnpj('11222333000182')).toBe(false)
    expect(isValidCnpj('00000000000000')).toBe(false)
    expect(normalizePixKey('12.ABC.345/01DE-35')).toEqual({ key: '12ABC34501DE35', kind: 'cnpj' })
  })

  it('accepts mobile numbers and normalizes to +55', () => {
    expect(normalizePixKey('(11) 98765-4321')).toEqual({ key: '+5511987654321', kind: 'phone' })
    expect(normalizePixKey('+55 11 98765-4321')).toEqual({ key: '+5511987654321', kind: 'phone' })
    expect(normalizePixKey('5511987654321')).toEqual({ key: '+5511987654321', kind: 'phone' })
    expect(normalizePixKey('+1 415 555 0100')).toBeNull()
    expect(normalizePixKey('1132654321')).toBeNull()
  })

  it('accepts e-mail and random keys', () => {
    expect(normalizePixKey(' Ana@Exemplo.com ')).toEqual({ key: 'ana@exemplo.com', kind: 'email' })
    expect(normalizePixKey('123E4567-E89B-12D3-A456-426614174000')).toEqual({ key: '123e4567-e89b-12d3-a456-426614174000', kind: 'random' })
    expect(normalizePixKey('ana@')).toBeNull()
  })

  it('rejects junk', () => {
    expect(normalizePixKey('')).toBeNull()
    expect(normalizePixKey('abc')).toBeNull()
    expect(normalizePixKey('1234')).toBeNull()
    expect(normalizePixKey('x'.repeat(100))).toBeNull()
  })

  it('formats for display and detects the kind', () => {
    expect(formatPixKey('52998224725')).toBe('529.982.247-25')
    expect(formatPixKey('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatPixKey('+5511987654321')).toBe('+55 (11) 98765-4321')
    expect(formatPixKey('ana@exemplo.com')).toBe('ana@exemplo.com')
    expect(formatPixKey('lixo')).toBe('lixo')
    expect(pixKindOf('52998224725')).toBe('cpf')
    expect(pixKindOf('lixo')).toBe('random')
  })
})

describe('pix copy and paste', () => {
  it('computes the CRC16-CCITT-FALSE check value', () => {
    expect(crc16('123456789')).toBe('29B1')
  })

  it('builds a static code with amount and a valid checksum', () => {
    const code = pixCopyPaste({ key: 'ana@exemplo.com', name: 'Ana Conceição', amount: 3050 })
    expect(code.startsWith('00020101021226')).toBe(true)
    expect(code).toContain('0014br.gov.bcb.pix0115ana@exemplo.com')
    expect(code).toContain('540530.50')
    expect(code).toContain('5913ANA CONCEICAO')
    expect(code).toContain('5802BR')
    expect(code.slice(-8, -4)).toBe('6304')
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)))
  })

  it('omits the amount and falls back for empty names', () => {
    const code = pixCopyPaste({ key: '52998224725', name: '日本' })
    expect(code).toContain('010211')
    expect(code).not.toContain('54')
    expect(code).toContain('5905RACHA')
  })
})
