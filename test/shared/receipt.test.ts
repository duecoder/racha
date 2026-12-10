import { describe, expect, it } from 'vitest'
import { parseReceiptText } from '../../src/shared/receipt'

describe('parseReceiptText', () => {
  it('finds the total on a TOTAL line', () => {
    const text = ['MERCADO BOM', 'ARROZ 5KG        25,90', 'FEIJAO 1KG        8,49', 'TOTAL R$          34,39'].join('\n')
    const scan = parseReceiptText(text)
    expect(scan.total).toBe(3439)
    expect(scan.candidates.map((item) => item.cents)).toEqual([2590, 849, 3439])
  })

  it('prefers the largest total-like value (service charge included)', () => {
    const text = 'TOTAL 100,00\nTAXA DE SERVICO 10,00\nVALOR A PAGAR 110,00'
    expect(parseReceiptText(text).total).toBe(11000)
  })

  it('does not treat subtotal, change or paid lines as the total', () => {
    const text = 'SUBTOTAL 50,00\nDESCONTO 5,00\nVALOR PAGO 100,00\nTROCO 55,00'
    const scan = parseReceiptText(text)
    expect(scan.total).toBeNull()
    expect(scan.candidates.map((item) => item.cents)).toEqual([5000, 500])
  })

  it('returns candidates without total when no keyword is present', () => {
    const scan = parseReceiptText('COCA COLA 2L 9,50\nPAO FRANCES 4,25')
    expect(scan.total).toBeNull()
    expect(scan.candidates).toEqual([
      { cents: 950, label: 'COCA COLA 2L' },
      { cents: 425, label: 'PAO FRANCES' },
    ])
  })

  it('parses thousands separators and dot decimals', () => {
    expect(parseReceiptText('TOTAL R$ 1.234,56').total).toBe(123456)
    expect(parseReceiptText('Total 12.34').total).toBe(1234)
  })

  it('ignores dates, quantities and amounts that are not money', () => {
    const scan = parseReceiptText('10.10.2026 12:30\n3 x 5\nCNPJ 12.345.678/0001-90\nITEM 7,00')
    expect(scan.candidates).toEqual([{ cents: 700, label: 'ITEM' }])
  })

  it('handles accents and case in keywords and empty text', () => {
    expect(parseReceiptText('Valor a Pagar: R$ 42,00').total).toBe(4200)
    expect(parseReceiptText('')).toEqual({ total: null, candidates: [] })
    expect(parseReceiptText('TOTAL 0,00').total).toBeNull()
  })
})
