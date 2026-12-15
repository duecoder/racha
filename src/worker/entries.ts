import { LIMITS } from '../shared/contract'
import type { Entry, EntryInput, EntryItem, ExpenseInput, Share } from '../shared/contract'
import { splitItems } from '../shared/items'
import type { ItemsSplitError } from '../shared/items'
import { isValidAmount } from '../shared/money'
import { checkExact, checkWeights, splitEqual, splitWeighted } from '../shared/split'
import { HttpError } from './errors'

export type NormalizedInput = EntryInput

type ItemsSplit = Extract<ExpenseInput['split'], { mode: 'items' }>

const ITEMS_ERRORS: Record<ItemsSplitError, [400 | 422, string, string]> = {
  empty: [400, 'invalid_split', 'Adicione pelo menos um item'],
  invalid_item_amount: [422, 'invalid_amount', 'O valor de cada item deve ficar entre R$ 0,01 e R$ 1.000.000,00'],
  duplicate_item: [400, 'invalid_split', 'Há itens repetidos'],
  item_without_members: [400, 'invalid_split', 'Todo item precisa de pelo menos uma pessoa'],
  unknown_member: [400, 'unknown_member', 'Alguma pessoa informada não existe'],
  invalid_adjustment: [422, 'invalid_adjustment', 'Taxa de serviço e desconto devem ficar entre R$ 0,00 e R$ 1.000.000,00'],
  discount_too_large: [400, 'invalid_split', 'O desconto não pode passar da soma dos itens'],
  total_out_of_range: [422, 'invalid_amount', 'O total deve ficar entre R$ 0,01 e R$ 1.000.000,00'],
}

function itemIds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `item-${index}`)
}

function normalizeItems(input: ExpenseInput, description: string, split: ItemsSplit): NormalizedInput {
  if (split.items.length > LIMITS.maxItems) {
    throw new HttpError(422, 'too_many_items', `A despesa aceita até ${LIMITS.maxItems} itens`)
  }
  const items = split.items.map((item) => ({ ...item, name: item.name.trim() }))
  if (items.some((item) => item.name.length < 1 || item.name.length > LIMITS.itemNameMax)) {
    throw new HttpError(422, 'invalid_item_name', `O nome do item deve ter de 1 a ${LIMITS.itemNameMax} caracteres`)
  }
  if (items.some((item) => new Set(item.memberIds).size !== item.memberIds.length)) {
    throw new HttpError(400, 'invalid_split', 'Há pessoas repetidas em um item')
  }
  const ids = itemIds(items.length)
  const result = splitItems({
    items: items.map((item, index) => ({ ...item, id: ids[index]! })),
    serviceFee: split.serviceFee,
    discount: split.discount,
    memberIds: items.flatMap((item) => item.memberIds),
  })
  if (!result.ok) {
    const [status, code, message] = ITEMS_ERRORS[result.reason]
    throw new HttpError(status, code, message)
  }
  return { ...input, description, amount: result.total, split: { ...split, items } }
}

export function normalizeInput(input: EntryInput): NormalizedInput {
  const byItems = input.kind === 'expense' && input.split.mode === 'items'
  if (!byItems && !isValidAmount(input.amount)) {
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

  if (input.split.mode === 'items') {
    return normalizeItems(input, description, input.split)
  } else if (input.split.mode === 'equal') {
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
        : split.mode === 'items'
          ? split.items.flatMap((item) => item.memberIds)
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
  if (split.mode === 'items') {
    const ids = split.items.map(() => crypto.randomUUID())
    const items: EntryItem[] = split.items.map((item, index) => ({ ...item, id: ids[index]!, memberIds: [...item.memberIds].sort() }))
    const result = splitItems({ items, serviceFee: split.serviceFee, discount: split.discount, memberIds: items.flatMap((item) => item.memberIds) })
    return {
      id,
      kind: 'expense',
      description: input.description,
      amount: input.amount,
      paidBy: input.paidBy,
      date: input.date,
      ...(input.category ? { category: input.category } : {}),
      splitMode: 'items',
      shares: result.ok ? result.shares : [],
      items,
      serviceFee: split.serviceFee,
      discount: split.discount,
      createdAt,
      updatedAt,
    }
  }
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
    ...(input.category ? { category: input.category } : {}),
    splitMode: split.mode,
    shares,
    createdAt,
    updatedAt,
  }
}
