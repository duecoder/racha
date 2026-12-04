import { LIMITS } from './contract'

const formatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function formatBRL(cents: number): string {
  return formatter.format(cents / 100)
}

export function parseBRL(input: string): number | null {
  const cleaned = input.replace(/R\$/gi, '').replace(/\s+/g, '')
  if (!/^[\d.,]+$/.test(cleaned)) return null

  let integerPart: string
  let decimalPart = ''

  const lastComma = cleaned.lastIndexOf(',')
  if (lastComma >= 0) {
    integerPart = cleaned.slice(0, lastComma)
    decimalPart = cleaned.slice(lastComma + 1)
    if (integerPart.includes(',')) return null
    if (!isValidThousands(integerPart)) return null
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    integerPart = cleaned
  } else {
    const dots = cleaned.split('.').length - 1
    if (dots > 1) return null
    const lastDot = cleaned.lastIndexOf('.')
    if (lastDot >= 0) {
      integerPart = cleaned.slice(0, lastDot)
      decimalPart = cleaned.slice(lastDot + 1)
    } else {
      integerPart = cleaned
    }
  }

  const integerDigits = integerPart.replace(/\./g, '')
  if (integerDigits === '' && decimalPart === '') return null
  if (!/^\d*$/.test(integerDigits) || !/^\d*$/.test(decimalPart)) return null
  if (decimalPart.length > 2) return null

  const whole = integerDigits === '' ? 0 : Number(integerDigits)
  const fraction = Number(decimalPart.padEnd(2, '0'))
  const cents = whole * 100 + fraction
  if (!Number.isSafeInteger(cents)) return null
  return cents
}

function isValidThousands(part: string): boolean {
  if (!part.includes('.')) return /^\d*$/.test(part)
  return /^\d{1,3}(\.\d{3})+$/.test(part)
}

export function digitsToCents(input: string): number {
  const digits = input.replace(/\D/g, '').slice(0, 12)
  return digits === '' ? 0 : Number(digits)
}

export function isValidAmount(cents: number): boolean {
  return Number.isInteger(cents) && cents >= LIMITS.amountMin && cents <= LIMITS.amountMax
}

export function centsToInput(cents: number): string {
  const value = Math.abs(cents)
  const whole = Math.floor(value / 100)
  const fraction = String(value % 100).padStart(2, '0')
  return `${whole},${fraction}`
}
