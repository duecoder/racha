import { LIMITS } from '../shared/contract'
import type { Entry, EntryInput, Share } from '../shared/contract'
import { isValidAmount } from '../shared/money'
import { checkExact, checkWeights, splitEqual, splitWeighted } from '../shared/split'
import { HttpError } from './errors'

export type NormalizedInput = EntryInput

export function normalizeInput(input: EntryInput): NormalizedInput {
  if (!isValidAmount(input.amount)) {
    throw new HttpError(422, 'invalid_amount', 'O valor deve ficar entre R$ 0,01 e R$ 1.000.000,00')
  }

  if (input.kind === 'payment') {
    if (input.from === input.to) {
      throw new HttpError(400, 'invalid_payment', 'Quem paga e quem recebe precisam ser pessoas diferentes')
    }
    return input
  }

  const description = input.description.trim()
  if (description.length < 1 || description.length > LIMITS.descriptionMax) {
    throw new HttpError(422, 'invalid_description', `A descrição deve ter de 1 a ${LIMITS.descriptionMax} caracteres`)
  }

  if (input.split.mode === 'equal') {
    const ids = new Set(input.split.memberIds)
    if (ids.size === 0) {
      throw new HttpError(400, 'invalid_split', 'Marque pelo menos uma pessoa na divisão')
    }
    if (ids.size !== input.split.memberIds.length) {
      throw new HttpError(400, 'invalid_split', 'Há pessoas repetidas na divisão')
    }
  } else if (input.split.mode === 'weights') {
    const check = checkWeights(input.split.weights)
    if (!check.ok) {
      const messages = {
        empty: 'Informe pelo menos um peso',
        invalid: `Os pesos devem ser números inteiros de 0 a ${LIMITS.weightMax}`,
        duplicate: 'Há pessoas repetidas na divisão',
        zero: 'Pelo menos um peso precisa ser maior que zero',
      }
      throw new HttpError(400, 'invalid_split', messages[check.reason])
    }
  } else {
    const check = checkExact(input.amount, input.split.shares)
    if (!check.ok) {
      const messages = {
        empty: 'Informe pelo menos uma parte',
        negative: 'As partes não podem ser negativas',
        duplicate: 'Há pessoas repetidas na divisão',
        zero: 'Pelo menos uma parte precisa ser maior que zero',
        sum: 'A soma das partes precisa ser igual ao valor da despesa',
      }
      throw new HttpError(400, 'invalid_split', messages[check.reason])
    }
  }

  return { ...input, description }
}

export function referencedIds(input: EntryInput): string[] {
  if (input.kind === 'payment') return [input.from, input.to]
  const split = input.split
  const ids =
    split.mode === 'equal'
      ? split.memberIds
      : split.mode === 'weights'
        ? split.weights.filter((item) => item.weight > 0).map((item) => item.memberId)
        : split.shares.map((share) => share.memberId)
  return [...new Set([input.paidBy, ...ids])]
}

export function buildEntry(input: NormalizedInput, id: string, createdAt: string, updatedAt: string): Entry {
  if (input.kind === 'payment') {
    return {
      id,
      kind: 'payment',
      amount: input.amount,
      from: input.from,
      to: input.to,
      date: input.date,
      createdAt,
      updatedAt,
    }
  }

  const split = input.split
  let shares: Share[]
  if (split.mode === 'equal') shares = splitEqual(input.amount, split.memberIds)
  else if (split.mode === 'weights') shares = splitWeighted(input.amount, split.weights)
  else shares = split.shares.filter((share) => share.amount > 0).sort((a, b) => (a.memberId < b.memberId ? -1 : 1))

  return {
    id,
    kind: 'expense',
    description: input.description,
    amount: input.amount,
    paidBy: input.paidBy,
    date: input.date,
    splitMode: split.mode,
    shares,
    createdAt,
    updatedAt,
  }
}
