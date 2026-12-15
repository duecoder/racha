export type PixKind = 'cpf' | 'cnpj' | 'phone' | 'email' | 'random'

export type PixKey = { key: string; kind: PixKind }

export const PIX_KIND_LABEL: Record<PixKind, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  phone: 'Celular',
  email: 'E-mail',
  random: 'Chave aleatória',
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const CNPJ_BODY = /^[A-Z0-9]{12}[0-9]{2}$/
const PHONE_CHARS = /^[+\d\s().-]+$/

function cpfDigit(digits: number[], length: number): number {
  let sum = 0
  for (let index = 0; index < length; index += 1) sum += (digits[index] ?? 0) * (length + 1 - index)
  const rest = (sum * 10) % 11
  return rest === 10 ? 0 : rest
}

export function isValidCpf(value: string): boolean {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false
  const digits = [...value].map(Number)
  return cpfDigit(digits, 9) === digits[9] && cpfDigit(digits, 10) === digits[10]
}

function cnpjDigit(values: number[], length: number): number {
  const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  let sum = 0
  for (let index = 0; index < length; index += 1) sum += (values[index] ?? 0) * (weights[index] ?? 0)
  const rest = sum % 11
  return rest < 2 ? 0 : 11 - rest
}

export function isValidCnpj(value: string): boolean {
  if (!CNPJ_BODY.test(value) || /^(.)\1{13}$/.test(value)) return false
  const values = [...value].map((char) => char.charCodeAt(0) - 48)
  return cnpjDigit(values, 12) === values[12] && cnpjDigit(values, 13) === values[13]
}

function isMobile(national: string): boolean {
  return /^[1-9][1-9]9\d{8}$/.test(national)
}

export function normalizePixKey(input: string): PixKey | null {
  const text = input.trim()
  if (text.length === 0 || text.length > 77) return null
  if (text.includes('@')) {
    const email = text.toLowerCase()
    return EMAIL.test(email) ? { key: email, kind: 'email' } : null
  }
  const lower = text.toLowerCase()
  if (UUID.test(lower)) return { key: lower, kind: 'random' }
  const alnum = text.toUpperCase().replace(/[.\-/\s]/g, '')
  if (isValidCnpj(alnum)) return { key: alnum, kind: 'cnpj' }
  if (!PHONE_CHARS.test(text)) return null
  const digits = text.replace(/\D/g, '')
  if (text.startsWith('+')) {
    return /^55\d{11}$/.test(digits) && isMobile(digits.slice(2)) ? { key: `+${digits}`, kind: 'phone' } : null
  }
  if (digits.length === 11) {
    if (isValidCpf(digits)) return { key: digits, kind: 'cpf' }
    return isMobile(digits) ? { key: `+55${digits}`, kind: 'phone' } : null
  }
  if (digits.length === 13 && digits.startsWith('55') && isMobile(digits.slice(2))) return { key: `+${digits}`, kind: 'phone' }
  return null
}

export function pixKindOf(key: string): PixKind {
  return normalizePixKey(key)?.kind ?? 'random'
}

export function formatPixKey(key: string): string {
  const normalized = normalizePixKey(key)
  if (!normalized) return key
  const { kind } = normalized
  if (kind === 'cpf') return key.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  if (kind === 'cnpj') return key.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5')
  if (kind === 'phone') return key.replace(/^\+55(\d{2})(\d{5})(\d{4})$/, '+55 ($1) $2-$3')
  return key
}

export function crc16(text: string): string {
  let crc = 0xffff
  for (let index = 0; index < text.length; index += 1) {
    crc ^= text.charCodeAt(index) << 8
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

function field(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`
}

function ascii(value: string, max: number, fallback: string): string {
  const clean = value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim()
  return clean.length > 0 ? clean : fallback
}

function decimal(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

export function pixCopyPaste(input: { key: string; name: string; amount?: number }): string {
  const withAmount = input.amount !== undefined && input.amount > 0
  const body =
    field('00', '01') +
    field('01', withAmount ? '12' : '11') +
    field('26', field('00', 'br.gov.bcb.pix') + field('01', input.key)) +
    field('52', '0000') +
    field('53', '986') +
    (withAmount ? field('54', decimal(input.amount!)) : '') +
    field('58', 'BR') +
    field('59', ascii(input.name, 25, 'RACHA')) +
    field('60', 'BRASIL') +
    field('62', field('05', '***')) +
    '6304'
  return body + crc16(body)
}
