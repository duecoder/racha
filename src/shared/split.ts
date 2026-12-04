import { LIMITS } from './contract'
import type { Share, Weight } from './contract'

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

export type WeightsCheck =
  | { ok: true; total: number }
  | { ok: false; reason: 'empty' | 'invalid' | 'duplicate' | 'zero' }

export function checkWeights(weights: Weight[]): WeightsCheck {
  if (weights.length === 0) return { ok: false, reason: 'empty' }
  if (weights.some((item) => !Number.isInteger(item.weight) || item.weight < 0 || item.weight > LIMITS.weightMax)) {
    return { ok: false, reason: 'invalid' }
  }
  if (new Set(weights.map((item) => item.memberId)).size !== weights.length) {
    return { ok: false, reason: 'duplicate' }
  }
  const total = weights.reduce((sum, item) => sum + item.weight, 0)
  if (total === 0) return { ok: false, reason: 'zero' }
  return { ok: true, total }
}

export function splitWeighted(amount: number, weights: Weight[]): Share[] {
  const active = weights.filter((item) => item.weight > 0).sort((a, b) => (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0))
  const total = active.reduce((sum, item) => sum + item.weight, 0)
  if (total === 0) return []

  const parts = active.map((item) => {
    const scaled = amount * item.weight
    const remainder = scaled % total
    return { memberId: item.memberId, weight: item.weight, amount: (scaled - remainder) / total, remainder }
  })

  const leftover = amount - parts.reduce((sum, part) => sum + part.amount, 0)
  const order = [...parts].sort((a, b) => b.remainder - a.remainder || (a.memberId < b.memberId ? -1 : 1))
  for (let index = 0; index < leftover; index++) order[index]!.amount += 1

  return parts.map(({ memberId, amount: value, weight }) => ({ memberId, amount: value, weight }))
}
