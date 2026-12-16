import { categoryLabel } from './categories'
import type { Entry } from './contract'
import { formatBRL } from './money'

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

function wordsOf(value: string): string {
  return normalizeText(value).replace(/[^\p{L}\p{N},.]+/gu, ' ')
}

function amountTerms(cents: number): string[] {
  const reais = Math.floor(cents / 100)
  const rest = String(cents % 100).padStart(2, '0')
  return [formatBRL(cents).replace(/[^\d,.]/g, ''), `${reais},${rest}`, `${reais}.${rest}`, cents % 100 === 0 ? String(reais) : '', String(cents)]
}

export function entrySearchText(entry: Entry, names: (id: string) => string): string {
  const parts: string[] = [entry.date, ...amountTerms(entry.amount)]
  if (entry.createdBy) parts.push(names(entry.createdBy))
  if (entry.kind === 'payment') {
    parts.push('acerto', 'pagamento', names(entry.from), names(entry.to))
  } else {
    parts.push(entry.description, names(entry.paidBy))
    if (entry.category) parts.push(categoryLabel(entry.category))
    for (const share of entry.shares) parts.push(names(share.memberId))
    for (const item of entry.items ?? []) parts.push(item.name, ...amountTerms(item.amount))
  }
  return ` ${wordsOf(parts.filter(Boolean).join(' '))} `
}

export function matchesQuery(haystack: string, query: string): boolean {
  const tokens = wordsOf(query).split(' ').filter(Boolean)
  return tokens.every((token) => haystack.includes(` ${token}`))
}
