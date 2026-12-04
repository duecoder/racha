import { describe, expect, it } from 'vitest'
import { centsToInput, digitsToCents, formatBRL, isValidAmount, parseBRL } from '../../src/shared/money'

describe('parseBRL', () => {
  it.each([
    ['12,34', 1234],
    ['12.34', 1234],
    ['1.234,56', 123456],
    ['R$ 5', 500],
    ['R$ 1.234,5', 123450],
    ['1.234', 123400],
    ['0,05', 5],
    ['5,', 500],
    [',5', 50],
    ['1.000.000,00', 100000000],
  ])('parses %s', (input, expected) => {
    expect(parseBRL(input)).toBe(expected)
  })

  it.each(['', 'abc', '-5', '1,234', '12,345', '1,2,3', '1.2.3', '12.345,6.7', '.', ',', '1.23.456,00', '99999999999999999999'])(
    'rejects %s',
    (input) => {
      expect(parseBRL(input)).toBeNull()
    },
  )
})

describe('formatBRL', () => {
  it('formats cents as currency', () => {
    expect(formatBRL(1234).replace(/\s/g, ' ')).toBe('R$ 12,34')
    expect(formatBRL(0).replace(/\s/g, ' ')).toBe('R$ 0,00')
  })
})

describe('helpers', () => {
  it('converts typed digits to cents', () => {
    expect(digitsToCents('1234')).toBe(1234)
    expect(digitsToCents('R$ 12,34')).toBe(1234)
    expect(digitsToCents('')).toBe(0)
  })

  it('formats cents for input fields', () => {
    expect(centsToInput(1234)).toBe('12,34')
    expect(centsToInput(5)).toBe('0,05')
  })

  it('validates amount limits', () => {
    expect(isValidAmount(1)).toBe(true)
    expect(isValidAmount(100_000_000)).toBe(true)
    expect(isValidAmount(0)).toBe(false)
    expect(isValidAmount(100_000_001)).toBe(false)
    expect(isValidAmount(1.5)).toBe(false)
  })
})
