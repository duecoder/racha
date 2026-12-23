import type { ShoppingItem, ShoppingList, ShoppingPurchase, ShoppingState } from './contract'
import { normalizeText } from './search'

export const SHOPPING_CATEGORIES = [
  { id: 'mercearia', label: 'Mercearia' },
  { id: 'carnes', label: 'Carnes' },
  { id: 'vegetarianos', label: 'Vegetarianos' },
  { id: 'refrigerados', label: 'Refrigerados' },
  { id: 'hortifruti', label: 'Hortifruti' },
  { id: 'bebidas', label: 'Bebidas' },
  { id: 'alcoolicas', label: 'Bebidas alcoólicas' },
  { id: 'limpeza', label: 'Limpeza' },
  { id: 'utilidades', label: 'Utilidades' },
  { id: 'outros', label: 'Outros' },
] as const

export type ShoppingCategoryId = (typeof SHOPPING_CATEGORIES)[number]['id']

export const SHOPPING_CATEGORY_IDS = SHOPPING_CATEGORIES.map((category) => category.id) as [ShoppingCategoryId, ...ShoppingCategoryId[]]

export const SHOPPING_UNITS = [
  { id: 'un', short: 'un', one: 'unidade', many: 'unidades' },
  { id: 'kg', short: 'kg', one: 'kg', many: 'kg' },
  { id: 'g', short: 'g', one: 'g', many: 'g' },
  { id: 'l', short: 'L', one: 'L', many: 'L' },
  { id: 'ml', short: 'ml', one: 'ml', many: 'ml' },
  { id: 'pacote', short: 'pct', one: 'pacote', many: 'pacotes' },
  { id: 'caixa', short: 'cx', one: 'caixa', many: 'caixas' },
  { id: 'garrafa', short: 'garr.', one: 'garrafa', many: 'garrafas' },
  { id: 'lata', short: 'lata', one: 'lata', many: 'latas' },
  { id: 'maco', short: 'maço', one: 'maço', many: 'maços' },
  { id: 'pe', short: 'pé', one: 'pé', many: 'pés' },
  { id: 'rolo', short: 'rolo', one: 'rolo', many: 'rolos' },
  { id: 'porcao', short: 'porção', one: 'porção', many: 'porções' },
] as const

export type ShoppingUnit = (typeof SHOPPING_UNITS)[number]['id']

export const SHOPPING_UNIT_IDS = SHOPPING_UNITS.map((unit) => unit.id) as [ShoppingUnit, ...ShoppingUnit[]]

export type ShoppingItemState = 'active' | 'already_have' | 'cancelled'

export type ShoppingStatus = 'pending' | 'partial' | 'purchased' | 'already_have' | 'cancelled'

export const SHOPPING_STATUS_LABELS: Record<ShoppingStatus, string> = {
  pending: 'Pendente',
  partial: 'Parcial',
  purchased: 'Comprado',
  already_have: 'Já temos',
  cancelled: 'Cancelado',
}

export const QUANTITY_SCALE = 1000
export const QUANTITY_MAX = 1_000_000_000

export function categoryOf(id: string): { id: ShoppingCategoryId; label: string } {
  return SHOPPING_CATEGORIES.find((category) => category.id === id) ?? { id: 'outros', label: 'Outros' }
}

export function unitOf(id: string): (typeof SHOPPING_UNITS)[number] {
  return SHOPPING_UNITS.find((unit) => unit.id === id) ?? SHOPPING_UNITS[0]
}

export type QuantityParse = { valid: boolean; value: number | null }

export function parseQuantity(input: string): QuantityParse {
  const text = input.trim().replace(/\s+/g, '')
  if (text === '') return { valid: true, value: null }
  if (!/^\d+([.,]\d{1,3})?$/.test(text)) return { valid: false, value: null }
  const [whole = '0', fraction = ''] = text.replace(',', '.').split('.')
  const value = Number(whole) * QUANTITY_SCALE + Number(fraction.padEnd(3, '0'))
  if (value <= 0 || value > QUANTITY_MAX) return { valid: false, value: null }
  return { valid: true, value }
}

export function quantityToInput(milli: number | null): string {
  if (milli === null) return ''
  return formatQuantity(milli)
}

export function formatQuantity(milli: number | null): string {
  if (milli === null) return 'A definir'
  const whole = Math.trunc(milli / QUANTITY_SCALE)
  const fraction = String(milli % QUANTITY_SCALE).padStart(3, '0').replace(/0+$/, '')
  const integer = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return fraction === '' ? integer : `${integer},${fraction}`
}

export function formatQuantityUnit(milli: number | null, unit: string): string {
  if (milli === null) return 'A definir'
  const meta = unitOf(unit)
  return `${formatQuantity(milli)} ${milli === QUANTITY_SCALE ? meta.one : meta.many}`
}

export function purchasesOf(item: Pick<ShoppingItem, 'id'>, purchases: readonly ShoppingPurchase[]): ShoppingPurchase[] {
  return purchases.filter((purchase) => purchase.itemId === item.id)
}

export function withPurchase(state: ShoppingState, purchase: ShoppingPurchase): ShoppingState {
  const known = state.purchases.some((candidate) => candidate.id === purchase.id)
  return { ...state, purchases: known ? state.purchases.map((candidate) => (candidate.id === purchase.id ? purchase : candidate)) : [...state.purchases, purchase] }
}

export function withoutPurchase(state: ShoppingState, purchaseId: string): ShoppingState {
  return { ...state, purchases: state.purchases.filter((purchase) => purchase.id !== purchaseId) }
}

export function withItemState(state: ShoppingState, itemId: string, itemState: ShoppingItem['state']): ShoppingState {
  return { ...state, items: state.items.map((candidate) => (candidate.id === itemId ? { ...candidate, state: itemState } : candidate)) }
}

export function boughtQuantity(itemPurchases: readonly ShoppingPurchase[]): number {
  return itemPurchases.reduce((sum, purchase) => sum + (purchase.quantity ?? 0), 0)
}

export function itemStatus(item: Pick<ShoppingItem, 'state' | 'quantity'>, itemPurchases: readonly ShoppingPurchase[]): ShoppingStatus {
  if (item.state === 'cancelled') return 'cancelled'
  if (item.state === 'already_have') return 'already_have'
  if (itemPurchases.length === 0) return 'pending'
  if (item.quantity === null || itemPurchases.some((purchase) => purchase.quantity === null)) return 'purchased'
  return boughtQuantity(itemPurchases) >= item.quantity ? 'purchased' : 'partial'
}

export function itemRemaining(item: Pick<ShoppingItem, 'state' | 'quantity'>, itemPurchases: readonly ShoppingPurchase[]): number | null {
  if (item.quantity === null) return null
  if (item.state !== 'active') return 0
  if (itemPurchases.some((purchase) => purchase.quantity === null)) return 0
  return Math.max(0, item.quantity - boughtQuantity(itemPurchases))
}

export type Progress = {
  total: number
  done: number
  partial: number
  pending: number
  percent: number
  optionalTotal: number
  optionalDone: number
}

const EMPTY_PROGRESS: Progress = { total: 0, done: 0, partial: 0, pending: 0, percent: 0, optionalTotal: 0, optionalDone: 0 }

export function progressOf(items: readonly ShoppingItem[], purchases: readonly ShoppingPurchase[]): Progress {
  const result = { ...EMPTY_PROGRESS }
  for (const item of items) {
    if (item.state === 'cancelled') continue
    const status = itemStatus(item, purchasesOf(item, purchases))
    const finished = status === 'purchased' || status === 'already_have'
    if (item.optional) {
      result.optionalTotal += 1
      if (finished) result.optionalDone += 1
      continue
    }
    result.total += 1
    if (finished) result.done += 1
    else if (status === 'partial') result.partial += 1
    else result.pending += 1
  }
  result.percent = result.total === 0 ? 0 : Math.floor((result.done * 100) / result.total)
  return result
}

export type Spending = { spent: number; purchases: number; unpriced: number }

export function spendingOf(items: readonly ShoppingItem[], purchases: readonly ShoppingPurchase[]): Spending {
  const ids = new Set(items.map((item) => item.id))
  const own = purchases.filter((purchase) => ids.has(purchase.itemId))
  return {
    spent: own.reduce((sum, purchase) => sum + (purchase.total ?? 0), 0),
    purchases: own.length,
    unpriced: own.filter((purchase) => purchase.total === null).length,
  }
}

export type ListStats = { progress: Progress; spending: Spending; unassigned: number }

export function listStats(items: readonly ShoppingItem[], purchases: readonly ShoppingPurchase[]): ListStats {
  const open = items.filter((item) => item.state === 'active' && !item.optional)
  return {
    progress: progressOf(items, purchases),
    spending: spendingOf(items, purchases),
    unassigned: open.filter((item) => item.assigneeIds.length === 0 && itemStatus(item, purchasesOf(item, purchases)) !== 'purchased').length,
  }
}

export type EventStats = ListStats & { lists: number; budget: number | null; remaining: number | null }

export function eventStats(
  event: { budget?: number },
  lists: readonly ShoppingList[],
  items: readonly ShoppingItem[],
  purchases: readonly ShoppingPurchase[],
): EventStats {
  const listIds = new Set(lists.map((list) => list.id))
  const own = items.filter((item) => listIds.has(item.listId))
  const stats = listStats(own, purchases)
  const budget = event.budget ?? null
  return { ...stats, lists: lists.length, budget, remaining: budget === null ? null : budget - stats.spending.spent }
}

export type CategoryGroup = { category: { id: ShoppingCategoryId; label: string }; items: ShoppingItem[]; progress: Progress }

export function groupByCategory(items: readonly ShoppingItem[], purchases: readonly ShoppingPurchase[]): CategoryGroup[] {
  const groups: CategoryGroup[] = []
  for (const category of SHOPPING_CATEGORIES) {
    const own = items.filter((item) => categoryOf(item.category).id === category.id).sort((a, b) => a.sortOrder - b.sortOrder)
    if (own.length > 0) groups.push({ category: { id: category.id, label: category.label }, items: own, progress: progressOf(own, purchases) })
  }
  return groups
}

export type ItemFilter = {
  query?: string
  status?: ShoppingStatus | 'open'
  category?: ShoppingCategoryId
  mine?: string | null
  unassigned?: boolean
}

export function filterItems(items: readonly ShoppingItem[], purchases: readonly ShoppingPurchase[], filter: ItemFilter): ShoppingItem[] {
  const query = normalizeText(filter.query ?? '')
  return items.filter((item) => {
    const status = itemStatus(item, purchasesOf(item, purchases))
    if (filter.status === 'open' && (status === 'purchased' || status === 'already_have' || status === 'cancelled')) return false
    if (filter.status && filter.status !== 'open' && status !== filter.status) return false
    if (filter.category && categoryOf(item.category).id !== filter.category) return false
    if (filter.mine && !item.assigneeIds.includes(filter.mine)) return false
    if (filter.unassigned && item.assigneeIds.length > 0) return false
    if (query !== '' && !normalizeText(item.name).includes(query)) return false
    return true
  })
}

export type EventPhase = 'upcoming' | 'ongoing' | 'finished' | 'undated'

export function eventPhase(event: { startDate?: string; endDate?: string }, today: string): EventPhase {
  if (!event.startDate) return 'undated'
  const end = event.endDate ?? event.startDate
  if (today < event.startDate) return 'upcoming'
  if (today > end) return 'finished'
  return 'ongoing'
}
