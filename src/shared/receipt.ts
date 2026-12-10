export type Candidate = { cents: number; label: string }

export type ReceiptScan = { total: number | null; candidates: Candidate[]; store: string | null }

const AMOUNT = /(?<![\d.,])(?:\d{1,3}(?:\.\d{3})+|\d+)[.,]\d{2}(?![\d]|[.,]\d)/g

const TOTAL_LINE = /\b(?:TOTAL|VALOR\s+A\s+PAGAR|A\s+PAGAR|VL\.?\s*TOTAL)\b/
const NOT_TOTAL = /SUB\s*-?\s*TOTAL|TRIBUT|IMPOST|ICMS|IBPT|ITENS|QTD|DESCONTO|ACRESC|TROCO|PAGO|RECEBIDO/
const IGNORED_LINE = /TROCO|DINHEIRO|CARTAO|CREDITO|DEBITO|PAGO|RECEBIDO|TRIBUT|IMPOST|ICMS|IBPT|PIX|CPF|CNPJ|TELEFONE|FONE/
const HEADER_LINE = /CNPJ|CPF|CUPOM|NOTA|DANFE|NFC|EXTRATO|FISCAL|DOCUMENTO|ENDERECO|\bRUA\b|\bAV\b|AVENIDA|TEL\b|FONE|WWW|HTTP|CONSUMIDOR|\bIE\b|\bIM\b/
const SKIP_NAME = /SUB\s*-?\s*TOTAL|TOTAL|DESCONTO|ACRESC|TROCO|DINHEIRO|CARTAO|CREDITO|DEBITO|PAGO|PIX|TRIBUT|IMPOST|ICMS|QTD|VALOR|FORMA|ITEM\b|CODIGO|DESCRICAO/

export const DESCRIPTION_MAX = 80

function normalize(line: string): string {
  return line.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
}

function toCents(raw: string): number {
  return Number(raw.replace(/\D/g, ''))
}

function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, space: string, letter: string) => space + letter.toUpperCase())
}

function cleanName(text: string): string {
  const cleaned = text
    .replace(/R\$/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:UN|UND|UNID|KG|PC|PCT|CX|LT)?\s*[xX*]\s*$/i, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s+(?:UN|UND|UNID|KG|PC|PCT|CX)\b\s*$/i, ' ')
    .replace(/(^|\s)\d{3,}(?=\s|$)/g, ' ')
    .replace(/[^\p{L}\p{N}\s./%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if ((cleaned.match(/\p{L}/gu) ?? []).length < 2) return ''
  return titleCase(cleaned).slice(0, 40).trim()
}

function looksLikeName(line: string): boolean {
  const upper = normalize(line)
  if (HEADER_LINE.test(upper) || SKIP_NAME.test(upper)) return false
  return cleanName(line) !== ''
}

export function parseReceiptText(text: string): ReceiptScan {
  const totals: number[] = []
  const candidates: Candidate[] = []
  let store: string | null = null
  let pendingName = ''

  for (const line of text.split(/\r?\n/)) {
    const matches = [...line.matchAll(AMOUNT)]
    if (matches.length === 0) {
      if (store === null && candidates.length === 0 && looksLikeName(line)) store = cleanName(line)
      pendingName = looksLikeName(line) ? cleanName(line) : ''
      continue
    }
    const upper = normalize(line)
    const last = matches[matches.length - 1]!
    const cents = toCents(last[0])
    if (cents <= 0) continue

    if (TOTAL_LINE.test(upper) && !NOT_TOTAL.test(upper)) totals.push(cents)
    const ignored = IGNORED_LINE.test(upper)
    const name = cleanName(line.slice(0, matches[0]!.index))
    const lineName = SKIP_NAME.test(upper) ? '' : name
    const label = lineName || (ignored ? '' : pendingName)
    pendingName = ''
    if (ignored) continue

    for (const match of matches) {
      const value = toCents(match[0])
      if (value <= 0) continue
      candidates.push({ cents: value, label })
    }
  }

  return { total: totals.length > 0 ? Math.max(...totals) : null, candidates, store }
}

export function describeItems(names: string[], fallback: string | null): string {
  const unique = [...new Set(names.filter((name) => name !== ''))]
  if (unique.length === 0) return fallback ?? ''
  let result = ''
  for (const name of unique) {
    const next = result === '' ? name : `${result}, ${name}`
    if (next.length > DESCRIPTION_MAX) {
      return result === '' ? name.slice(0, DESCRIPTION_MAX) : `${result.slice(0, DESCRIPTION_MAX - 1)}…`
    }
    result = next
  }
  return result
}
