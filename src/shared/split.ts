import type { Share } from './contract'

export function splitEqual(amount: number, memberIds: string[]): Share[] {
  const ids = [...new Set(memberIds)].sort()
  if (ids.length === 0) return []
  const base = Math.floor(amount / ids.length)
  const remainder = amount % ids.length
  return ids.map((memberId, index) => ({
    memberId,
    amount: base + (index < remainder ? 1 : 0),
  }))
}

export function sumShares(shares: Share[]): number {
  return shares.reduce((total, share) => total + share.amount, 0)
}

export type ExactCheck =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'negative' | 'duplicate' | 'zero' | 'sum'; difference: number }

export function checkExact(amount: number, shares: Share[]): ExactCheck {
  const difference = amount - sumShares(shares)
  if (shares.length === 0) return { ok: false, reason: 'empty', difference }
  if (shares.some((share) => !Number.isInteger(share.amount) || share.amount < 0)) {
    return { ok: false, reason: 'negative', difference }
  }
  if (new Set(shares.map((share) => share.memberId)).size !== shares.length) {
    return { ok: false, reason: 'duplicate', difference }
  }
  if (shares.every((share) => share.amount === 0)) return { ok: false, reason: 'zero', difference }
  if (difference !== 0) return { ok: false, reason: 'sum', difference }
  return { ok: true }
}
