import { describe, expect, it } from 'vitest'
import { describeItems, parseReceiptText } from '../../src/shared/receipt'

describe('parseReceiptText', () => {
  it('finds the total on a TOTAL line', () => {
    const text = ['MERCADO BOM', 'ARROZ 5KG        25,90', 'FEIJAO 1KG        8,49', 'TOTAL R$          34,39'].join('\n')
    const scan = parseReceiptText(text)
    expect(scan.total).toBe(3439)
    expect(scan.candidates.map((item) => item.cents)).toEqual([2590, 849, 3439])
    expect(scan.candidates.slice(0, 2).map((item) => item.label)).toEqual(['Arroz 5kg', 'Feijao 1kg'])
    expect(scan.store).toBe('Mercado Bom')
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
      { cents: 950, label: 'Coca Cola 2l' },
      { cents: 425, label: 'Pao Frances' },
    ])
  })

  it('parses thousands separators and dot decimals', () => {
    expect(parseReceiptText('TOTAL R$ 1.234,56').total).toBe(123456)
    expect(parseReceiptText('Total 12.34').total).toBe(1234)
  })

  it('ignores dates, quantities and amounts that are not money', () => {
    const scan = parseReceiptText('10.10.2026 12:30\n3 x 5\nCNPJ 12.345.678/0001-90\nITEM 7,00')
    expect(scan.candidates).toEqual([{ cents: 700, label: '' }])
  })

  it('handles accents and case in keywords and empty text', () => {
    expect(parseReceiptText('Valor a Pagar: R$ 42,00').total).toBe(4200)
    expect(parseReceiptText('')).toEqual({ total: null, candidates: [], store: null })
    expect(parseReceiptText('TOTAL 0,00').total).toBeNull()
  })
})

describe('item names', () => {
  it('strips barcodes, quantities and unit prices from names', () => {
    const text = 'MERCADO BOM\n001 7891234567890 ARROZ TIO JOAO 1 UN x 25,90 25,90\n002 7890000000011 LEITE INTEGRAL 2 x 5,99 11,98'
    const labels = parseReceiptText(text).candidates.map((item) => item.label)
    expect(labels).toEqual(['Arroz Tio Joao', 'Arroz Tio Joao', 'Leite Integral', 'Leite Integral'])
  })

  it('uses the previous line as the name when the price is on the next line', () => {
    const text = 'PADARIA CENTRAL\nPAO FRANCES\n1 UN x 4,25 4,25\nCAFE COM LEITE\n6,50'
    const scan = parseReceiptText(text)
    expect(scan.store).toBe('Padaria Central')
    expect(scan.candidates.map((item) => item.label)).toEqual(['Pao Frances', 'Pao Frances', 'Cafe Com Leite'])
  })

  it('skips header lines when looking for the store name', () => {
    expect(parseReceiptText('CNPJ 12.345.678/0001-90\nCUPOM FISCAL\nLANCHONETE DO ZE\nX-BURGER 18,00').store).toBe('Lanchonete Do Ze')
  })
})

describe('describeItems', () => {
  it('joins unique names and falls back to the store', () => {
    expect(describeItems(['Arroz', 'Feijao', 'Arroz', ''], 'Mercado')).toBe('Arroz, Feijao')
    expect(describeItems([], 'Mercado')).toBe('Mercado')
    expect(describeItems([''], null)).toBe('')
  })

  it('truncates long lists to 80 characters', () => {
    const names = Array.from({ length: 20 }, (_, i) => `Produto numero ${i}`)
    const result = describeItems(names, null)
    expect(result.length).toBeLessThanOrEqual(80)
    expect(result.endsWith('…')).toBe(true)
    expect(describeItems(['x'.repeat(100)], null)).toHaveLength(80)
  })
})
