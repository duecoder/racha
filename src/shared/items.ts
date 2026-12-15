import { LIMITS } from './contract'
import type { Share, Weight } from './contract'
import { splitEqual, splitWeighted, sumShares } from './split'

export type ReceiptItem = { id: string; name: string; amount: number; memberIds: string[] }

export type ReceiptItemsInput = {
  items: ReceiptItem[]
  serviceFee: number
  discount: number
  memberIds: string[]
}

export type ItemsSplitError =
  | 'empty'
  | 'invalid_item_amount'
  | 'duplicate_item'
  | 'item_without_members'
  | 'unknown_member'
  | 'invalid_adjustment'
  | 'discount_too_large'
  | 'total_out_of_range'

export type ItemsSplitResult =
  | { ok: true; total: number; shares: Share[] }
  | { ok: false; reason: ItemsSplitError; itemId?: string; memberId?: string }

function isCents(value: number): boolean {
  return Number.isInteger(value) && value >= 0
}

function addTo(totals: Map<string, number>, shares: Share[], sign: 1 | -1): void {
  for (const share of shares) {
    totals.set(share.memberId, (totals.get(share.memberId) ?? 0) + sign * share.amount)
  }
}

export function splitItems(input: ReceiptItemsInput): ItemsSplitResult {
  const { items, serviceFee, discount } = input
  if (items.length === 0) return { ok: false, reason: 'empty' }
  if (!isCents(serviceFee) || !isCents(discount)) return { ok: false, reason: 'invalid_adjustment' }

  const known = new Set(input.memberIds)
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item.id)) return { ok: false, reason: 'duplicate_item', itemId: item.id }
    seen.add(item.id)
    if (!Number.isInteger(item.amount) || item.amount <= 0) {
      return { ok: false, reason: 'invalid_item_amount', itemId: item.id }
    }
    if (item.memberIds.length === 0) return { ok: false, reason: 'item_without_members', itemId: item.id }
    const unknown = item.memberIds.find((memberId) => !known.has(memberId))
    if (unknown !== undefined) return { ok: false, reason: 'unknown_member', itemId: item.id, memberId: unknown }
  }

  const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0)
  if (discount > itemsTotal) return { ok: false, reason: 'discount_too_large' }
  const total = itemsTotal + serviceFee - discount
  if (total < LIMITS.amountMin || total > LIMITS.amountMax || itemsTotal > LIMITS.amountMax) {
    return { ok: false, reason: 'total_out_of_range' }
  }

  const consumed = new Map<string, number>()
  for (const item of items) addTo(consumed, splitEqual(item.amount, item.memberIds), 1)

  const weights: Weight[] = [...consumed].map(([memberId, weight]) => ({ memberId, weight }))
  const final = new Map(consumed)
  addTo(final, splitWeighted(serviceFee, weights), 1)
  addTo(final, splitWeighted(discount, weights), -1)

  const shares: Share[] = [...final]
    .map(([memberId, amount]) => ({ memberId, amount }))
    .sort((a, b) => (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0))

  return { ok: true, total: sumShares(shares), shares }
}

export function toggleBrush(current: string[], brush: string[]): string[] {
  if (brush.length === 0) return current
  const has = new Set(current)
  const all = brush.every((memberId) => has.has(memberId))
  if (all) return current.filter((memberId) => !brush.includes(memberId))
  return [...current, ...brush.filter((memberId) => !has.has(memberId))]
}

export function percentOf(cents: number, percent: number): number {
  return Math.round((cents * percent) / 100)
}
