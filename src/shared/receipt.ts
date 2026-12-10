export type Candidate = { cents: number; label: string }

export type ReceiptScan = { total: number | null; candidates: Candidate[] }

const AMOUNT = /(?<![\d.,])(?:\d{1,3}(?:\.\d{3})+|\d+)[.,]\d{2}(?![\d]|[.,]\d)/g

const TOTAL_LINE = /\b(?:TOTAL|VALOR\s+A\s+PAGAR|A\s+PAGAR|VL\.?\s*TOTAL)\b/
const NOT_TOTAL = /SUB\s*-?\s*TOTAL|TRIBUT|IMPOST|ICMS|IBPT|ITENS|QTD|DESCONTO|ACRESC|TROCO|PAGO|RECEBIDO/
const IGNORED_LINE = /TROCO|DINHEIRO|CARTAO|CREDITO|DEBITO|PAGO|RECEBIDO|TRIBUT|IMPOST|ICMS|IBPT|PIX|CPF|CNPJ|TELEFONE|FONE/

function normalize(line: string): string {
  return line.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
}

function toCents(raw: string): number {
  const digits = raw.replace(/\D/g, '')
  return Number(digits)
}

function cleanLabel(text: string): string {
  return text
    .replace(/R\$/gi, ' ')
    .replace(/[^\p{L}\p{N}\s./%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
}

export function parseReceiptText(text: string): ReceiptScan {
  const totals: number[] = []
  const candidates: Candidate[] = []

  for (const line of text.split(/\r?\n/)) {
    const matches = [...line.matchAll(AMOUNT)]
    if (matches.length === 0) continue
    const upper = normalize(line)
    const last = matches[matches.length - 1]!
    const cents = toCents(last[0])
    if (cents <= 0) continue

    if (TOTAL_LINE.test(upper) && !NOT_TOTAL.test(upper)) totals.push(cents)
    if (IGNORED_LINE.test(upper)) continue

    for (const match of matches) {
      const value = toCents(match[0])
      if (value <= 0) continue
      const before = line.slice(0, match.index)
      candidates.push({ cents: value, label: cleanLabel(before) })
    }
  }

  return { total: totals.length > 0 ? Math.max(...totals) : null, candidates }
}
