import { describe, expect, it } from 'vitest'
import { UNREADABLE_ITEM, describeItems, parseReceiptItems, parseReceiptText } from '../../src/shared/receipt'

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

const NFCE = [
  'SUPERMERCADO BOM PRECO LTDA',
  'CNPJ: 12.345.678/0001-90  IE 123.456.789.110',
  'RUA DAS FLORES, 100 - CENTRO',
  'DANFE NFC-e - Documento Auxiliar da',
  'Nota Fiscal de Consumidor Eletronica',
  'CODIGO DESCRICAO QTD UN VL UNIT R$ VL ITEM R$',
  '001 7891234567890 ARROZ TIO JOAO 5KG 1 UN x 25,90 25,90',
  '002 7890000000011 LEITE INTEGRAL 2 UN x 5,99 11,98',
  '003 0000000000123 QUEIJO MUSSARELA 0,450 KG x 39,90 17,96',
  '004 7894900011517 COCA COLA 2L',
  '1 UN x 9,50 9,50',
  'QTD. TOTAL DE ITENS 4',
  'SUBTOTAL R$ 65,34',
  'DESCONTO R$ 5,00',
  'VALOR TOTAL R$ 60,34',
  'FORMA DE PAGAMENTO VALOR PAGO',
  'Cartao de Credito 60,34',
  'Tributos Totais Incidentes (Lei Federal 12.741/2012) R$ 12,10',
].join('\n')

const SAT = [
  'PADARIA E CONFEITARIA SAO JOSE',
  'CUPOM FISCAL ELETRONICO - SAT',
  'CPF/CNPJ do Consumidor: 123.456.789-09',
  '#|COD|DESC|QTD|UN|VL UN R$|VL ITEM R$',
  '001 0012 PAO FRANCES 0,520 KG 14,90 7,75',
  '002 0045 CAFE COM LEITE 1 UN 6,50 6,50',
  '003 0099 BOLO DE CENOURA UN 8,00',
  'TOTAL R$ 22,25',
  'Dinheiro 50,00',
  'Troco 27,75',
].join('\n')

const RESTAURANT = [
  'RESTAURANTE E CHOPERIA DO ZE',
  'MESA 12  GARCOM: CARLOS',
  '2 CHOPP BRAHMA 0,3L     18,00    36,00',
  'PORCAO BATATA FRITA 1 UN  32,00',
  '1x PICANHA NA CHAPA  89,90',
  'COUVERT ARTISTICO 2  x  12,00  24,00',
  'SUBTOTAL 181,90',
  'DESCONTO 10,00',
  'TAXA DE SERVICO 10% 17,19',
  'TOTAL A PAGAR 189,09',
].join('\n')

describe('parseReceiptItems', () => {
  it('reads an NFC-e with clean item names, line totals and discount', () => {
    const scan = parseReceiptItems(NFCE)
    expect(scan.items).toEqual([
      { name: 'Arroz Tio Joao 5kg', cents: 2590 },
      { name: 'Leite Integral', cents: 1198 },
      { name: 'Queijo Mussarela', cents: 1796 },
      { name: 'Coca Cola 2l', cents: 950 },
    ])
    expect(scan.total).toBe(6034)
    expect(scan.discount).toBe(500)
    expect(scan.serviceFee).toBe(0)
    expect(scan.store).toBe('Supermercado Bom Preco Ltda')
  })

  it('reads a SAT receipt and ignores payment lines', () => {
    const scan = parseReceiptItems(SAT)
    expect(scan.items).toEqual([
      { name: 'Pao Frances', cents: 775 },
      { name: 'Cafe Com Leite', cents: 650 },
      { name: 'Bolo De Cenoura', cents: 800 },
    ])
    expect(scan.total).toBe(2225)
    expect(scan.store).toBe('Padaria E Confeitaria Sao Jose')
  })

  it('reads a restaurant bill with service fee, couvert and discount', () => {
    const scan = parseReceiptItems(RESTAURANT)
    expect(scan.items).toEqual([
      { name: 'Chopp Brahma 0,3l', cents: 3600 },
      { name: 'Porcao Batata Frita', cents: 3200 },
      { name: 'Picanha Na Chapa', cents: 8990 },
      { name: 'Couvert Artistico', cents: 2400 },
    ])
    expect(scan.serviceFee).toBe(1719)
    expect(scan.discount).toBe(1000)
    expect(scan.total).toBe(18909)
  })

  it('never leaves quantity, weight, unit or code in the name', () => {
    const lines = [
      '001 7891234567890 DETERGENTE YPE 3 UN x 2,49 7,47',
      'SABONETE 12 CX 20,00',
      '2 UN x 5,99 11,98',
      'UN 4,00',
      'KG 0,450 KG 9,00',
    ].join('\n')
    const names = parseReceiptItems(lines).items.map((item) => item.name)
    expect(names).toEqual(['Detergente Ype', 'Sabonete', UNREADABLE_ITEM, UNREADABLE_ITEM, UNREADABLE_ITEM])
    for (const name of names) expect(name).not.toMatch(/\b(?:UN|KG|CX)\b|\d{3,}|\bx\b/i)
  })

  it('names unreadable lines "Item ilegível" and keeps the value', () => {
    const scan = parseReceiptItems('MERCADO\n01/02/2026 12:30\n@@ #1 ~~ 12,34\n7,00\nTOTAL 19,34')
    expect(scan.items).toEqual([
      { name: UNREADABLE_ITEM, cents: 1234 },
      { name: UNREADABLE_ITEM, cents: 700 },
    ])
  })

  it('uses the previous line as the name when the price is on the next line', () => {
    const scan = parseReceiptItems('PAO FRANCES\n1 UN x 4,25 4,25\nCAFE\n6,50')
    expect(scan.items).toEqual([
      { name: 'Pao Frances', cents: 425 },
      { name: 'Cafe', cents: 650 },
    ])
  })

  it('returns the items even without a clear total', () => {
    const scan = parseReceiptItems('COCA COLA 2L 9,50\nPAO FRANCES 4,25')
    expect(scan.total).toBeNull()
    expect(scan.items).toEqual([
      { name: 'Coca Cola 2l', cents: 950 },
      { name: 'Pao Frances', cents: 425 },
    ])
  })

  it('takes the amount from the line after a lone keyword', () => {
    const scan = parseReceiptItems('PIZZA GRANDE 60,00\nTAXA DE SERVICO\n6,00\nDESCONTO\n3,00\nTOTAL\nR$ 63,00')
    expect(scan.items).toEqual([{ name: 'Pizza Grande', cents: 6000 }])
    expect(scan.serviceFee).toBe(600)
    expect(scan.discount).toBe(300)
    expect(scan.total).toBe(6300)
  })

  it('ignores zero values, percentages and empty text', () => {
    expect(parseReceiptItems('SUCO 0,00\nICMS 18,00%\nAGUA 3,00').items).toEqual([{ name: 'Agua', cents: 300 }])
    expect(parseReceiptItems('')).toEqual({ items: [], total: null, serviceFee: 0, discount: 0, store: null })
  })

  it('does not collect items after the total', () => {
    const scan = parseReceiptItems('AGUA 3,00\nTOTAL 3,00\nOBRIGADO\n3,00')
    expect(scan.items).toEqual([{ name: 'Agua', cents: 300 }])
  })
})
