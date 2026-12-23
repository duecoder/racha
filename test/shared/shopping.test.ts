import { describe, expect, it } from 'vitest'
import type { ShoppingItem, ShoppingPurchase, ShoppingState } from '../../src/shared/contract'
import {
  boughtQuantity,
  eventPhase,
  eventStats,
  filterItems,
  formatQuantity,
  formatQuantityUnit,
  groupByCategory,
  itemRemaining,
  itemStatus,
  listStats,
  parseQuantity,
  progressOf,
  quantityToInput,
  spendingOf,
  withItemState,
  withPurchase,
  withoutPurchase,
} from '../../src/shared/shopping'
import { SHOPPING_TEMPLATES, findTemplate } from '../../src/shared/shoppingTemplates'

let counter = 0
function item(partial: Partial<ShoppingItem> = {}): ShoppingItem {
  counter += 1
  return { id: `i${counter}`, listId: 'l1', name: `Item ${counter}`, category: 'mercearia', quantity: 5000, unit: 'kg', optional: false, state: 'active', assigneeIds: [], sortOrder: counter, ...partial }
}

function purchase(itemId: string, partial: Partial<ShoppingPurchase> = {}): ShoppingPurchase {
  counter += 1
  return { id: `p${counter}`, itemId, memberId: 'm1', quantity: 1000, total: 1000, createdAt: '2026-12-31T10:00:00.000Z', billed: false, canEdit: true, ...partial }
}

describe('quantity parsing and formatting', () => {
  it('parses decimals with comma or dot into thousandths', () => {
    expect(parseQuantity('2,5')).toEqual({ valid: true, value: 2500 })
    expect(parseQuantity('2.5')).toEqual({ valid: true, value: 2500 })
    expect(parseQuantity(' 10 ')).toEqual({ valid: true, value: 10000 })
    expect(parseQuantity('0,125')).toEqual({ valid: true, value: 125 })
    expect(parseQuantity('3,5')).toEqual({ valid: true, value: 3500 })
  })

  it('treats empty as unknown and rejects zero, negatives, too many decimals and garbage', () => {
    expect(parseQuantity('')).toEqual({ valid: true, value: null })
    expect(parseQuantity('   ')).toEqual({ valid: true, value: null })
    for (const bad of ['0', '0,0', '-1', '1,2345', 'abc', '1,2,3', '9999999999']) expect(parseQuantity(bad).valid).toBe(false)
  })

  it('formats without float noise and shows A definir for unknown', () => {
    expect(formatQuantity(null)).toBe('A definir')
    expect(formatQuantity(2500)).toBe('2,5')
    expect(formatQuantity(5000)).toBe('5')
    expect(formatQuantity(125)).toBe('0,125')
    expect(formatQuantity(1_234_000)).toBe('1.234')
    expect(quantityToInput(null)).toBe('')
    expect(quantityToInput(3500)).toBe('3,5')
  })

  it('pluralizes the unit', () => {
    expect(formatQuantityUnit(1000, 'pe')).toBe('1 pé')
    expect(formatQuantityUnit(2000, 'pe')).toBe('2 pés')
    expect(formatQuantityUnit(12000, 'caixa')).toBe('12 caixas')
    expect(formatQuantityUnit(2500, 'kg')).toBe('2,5 kg')
    expect(formatQuantityUnit(null, 'kg')).toBe('A definir')
    expect(formatQuantityUnit(1000, 'desconhecida')).toBe('1 unidade')
  })
})

describe('item status', () => {
  it('is pending, partial then purchased as purchases add up', () => {
    const meat = item({ quantity: 8500 })
    expect(itemStatus(meat, [])).toBe('pending')
    const first = purchase(meat.id, { quantity: 5000, total: 22500 })
    expect(itemStatus(meat, [first])).toBe('partial')
    expect(itemRemaining(meat, [first])).toBe(3500)
    const second = purchase(meat.id, { quantity: 3500, total: 17500 })
    expect(boughtQuantity([first, second])).toBe(8500)
    expect(itemStatus(meat, [first, second])).toBe('purchased')
    expect(itemRemaining(meat, [first, second])).toBe(0)
  })

  it('counts a purchase beyond the plan as purchased and never goes negative', () => {
    const rice = item({ quantity: 5000 })
    const over = [purchase(rice.id, { quantity: 6000 })]
    expect(itemStatus(rice, over)).toBe('purchased')
    expect(itemRemaining(rice, over)).toBe(0)
  })

  it('completes an item without a planned quantity with any purchase', () => {
    const spices = item({ quantity: null })
    expect(itemStatus(spices, [])).toBe('pending')
    expect(itemStatus(spices, [purchase(spices.id, { quantity: null, total: null })])).toBe('purchased')
    expect(itemRemaining(spices, [])).toBeNull()
  })

  it('completes a planned item when a purchase has no quantity', () => {
    const milk = item({ quantity: 12000 })
    const unknown = [purchase(milk.id, { quantity: null, total: null })]
    expect(itemStatus(milk, unknown)).toBe('purchased')
    expect(itemRemaining(milk, unknown)).toBe(0)
  })

  it('keeps manual states regardless of purchases', () => {
    const have = item({ state: 'already_have' })
    const gone = item({ state: 'cancelled' })
    expect(itemStatus(have, [])).toBe('already_have')
    expect(itemStatus(gone, [purchase(gone.id)])).toBe('cancelled')
    expect(itemRemaining(have, [])).toBe(0)
  })
})

describe('progress and spending', () => {
  it('counts only required, non cancelled items in the main progress', () => {
    const done = item()
    const partial = item({ quantity: 4000 })
    const pending = item()
    const have = item({ state: 'already_have' })
    const cancelled = item({ state: 'cancelled' })
    const optionalDone = item({ optional: true })
    const optionalPending = item({ optional: true })
    const purchases = [purchase(done.id, { quantity: 5000 }), purchase(partial.id, { quantity: 1000 }), purchase(optionalDone.id, { quantity: 5000 })]
    const progress = progressOf([done, partial, pending, have, cancelled, optionalDone, optionalPending], purchases)
    expect(progress).toEqual({ total: 4, done: 2, partial: 1, pending: 1, percent: 50, optionalTotal: 2, optionalDone: 1 })
  })

  it('reports zero percent for an empty list instead of dividing by zero', () => {
    expect(progressOf([], []).percent).toBe(0)
    expect(progressOf([item({ optional: true })], []).percent).toBe(0)
  })

  it('sums known totals and counts purchases without a price separately', () => {
    const a = item()
    const b = item()
    const other = item({ listId: 'l2' })
    const purchases = [purchase(a.id, { total: 22500 }), purchase(a.id, { total: 17500 }), purchase(b.id, { total: null }), purchase(other.id, { total: 999 })]
    expect(spendingOf([a, b], purchases)).toEqual({ spent: 40000, purchases: 3, unpriced: 1 })
  })

  it('builds list and event stats with budget and unassigned counts', () => {
    const a = item({ assigneeIds: ['m1'] })
    const b = item()
    const c = item({ listId: 'l2' })
    const purchases = [purchase(a.id, { quantity: 5000, total: 30000 })]
    const list = listStats([a, b], purchases)
    expect(list.unassigned).toBe(1)
    expect(list.progress.done).toBe(1)
    const event = eventStats({ budget: 100000 }, [{ id: 'l1', eventId: 'e1', name: 'A', archived: false, createdAt: 'x' }], [a, b, c], purchases)
    expect(event).toMatchObject({ lists: 1, budget: 100000, remaining: 70000 })
    expect(event.progress.total).toBe(2)
    expect(eventStats({}, [], [], []).remaining).toBeNull()
  })
})

describe('grouping and filtering', () => {
  const rice = item({ name: 'Arroz', category: 'mercearia', assigneeIds: ['m1'], sortOrder: 2 })
  const beans = item({ name: 'Feijão', category: 'mercearia', sortOrder: 1 })
  const meat = item({ name: 'Linguiça', category: 'carnes' })
  const gone = item({ name: 'Cancelado', category: 'carnes', state: 'cancelled' })
  const weird = item({ name: 'Mistério', category: 'outros' })
  const purchases = [purchase(rice.id, { quantity: 5000 })]
  const all = [rice, beans, meat, gone, weird]

  it('groups by category in the fixed order, sorted inside each group', () => {
    const groups = groupByCategory(all, purchases)
    expect(groups.map((group) => group.category.id)).toEqual(['mercearia', 'carnes', 'outros'])
    expect(groups[0]!.items.map((entry) => entry.name)).toEqual(['Feijão', 'Arroz'])
    expect(groups[0]!.progress.done).toBe(1)
  })

  it('filters by status, text without accents, category, owner and unassigned', () => {
    expect(filterItems(all, purchases, { status: 'open' }).map((entry) => entry.name)).toEqual(['Feijão', 'Linguiça', 'Mistério'])
    expect(filterItems(all, purchases, { status: 'purchased' }).map((entry) => entry.name)).toEqual(['Arroz'])
    expect(filterItems(all, purchases, { status: 'cancelled' }).map((entry) => entry.name)).toEqual(['Cancelado'])
    expect(filterItems(all, purchases, { query: 'feijao' }).map((entry) => entry.name)).toEqual(['Feijão'])
    expect(filterItems(all, purchases, { query: 'LINGUICA' }).map((entry) => entry.name)).toEqual(['Linguiça'])
    expect(filterItems(all, purchases, { category: 'carnes' })).toHaveLength(2)
    expect(filterItems(all, purchases, { mine: 'm1' }).map((entry) => entry.name)).toEqual(['Arroz'])
    expect(filterItems(all, purchases, { unassigned: true })).toHaveLength(4)
    expect(filterItems(all, purchases, {})).toHaveLength(5)
  })

  it('falls back to Outros and unidade for unknown ids', () => {
    const [group] = groupByCategory([item({ category: 'invalida' as never })], [])
    expect(group!.category.id).toBe('outros')
  })
})

describe('event phase', () => {
  it('derives the phase from the dates', () => {
    const event = { startDate: '2026-12-31', endDate: '2027-01-03' }
    expect(eventPhase(event, '2026-12-20')).toBe('upcoming')
    expect(eventPhase(event, '2026-12-31')).toBe('ongoing')
    expect(eventPhase(event, '2027-01-03')).toBe('ongoing')
    expect(eventPhase(event, '2027-01-04')).toBe('finished')
    expect(eventPhase({ startDate: '2026-12-31' }, '2026-12-31')).toBe('ongoing')
    expect(eventPhase({}, '2026-12-31')).toBe('undated')
  })
})

describe('template Réveillon 2027', () => {
  const template = findTemplate('reveillon-2027')!
  const [initial, restock] = template.lists

  it('exists and is the only template', () => {
    expect(SHOPPING_TEMPLATES).toHaveLength(1)
    expect(findTemplate('nao-existe')).toBeUndefined()
    expect(template.event).toMatchObject({ startDate: '2026-12-31', endDate: '2027-01-03' })
  })

  it('has 61 + 20 = 81 rows and 70 distinct products', () => {
    expect(initial!.items).toHaveLength(61)
    expect(restock!.items).toHaveLength(20)
    const names = new Set([...initial!.items, ...restock!.items].map((entry) => entry.name))
    expect(names.size).toBe(70)
  })

  it('preserves the consolidated totals', () => {
    const total = (name: string) => [...initial!.items, ...restock!.items].filter((entry) => entry.name === name).reduce((sum, entry) => sum + (entry.quantity ?? 0), 0)
    const expected: Record<string, number> = {
      'Carne bovina': 8500,
      'Linguiça': 3500,
      'Frango ou porco para churrasco': 4500,
      'Frango para strogonoff': 3500,
      'Carne moída': 2000,
      'Hambúrguer tradicional': 26000,
      'Hambúrguer vegetariano': 9000,
      'Espetinhos vegetarianos': 25000,
      'Queijo coalho': 2500,
      'Pão de alho': 55000,
      'Pão de forma': 8000,
      'Pão de hambúrguer': 35000,
      'Tomate': 5000,
      'Alface': 3000,
      'Água': 190000,
      'Gelo': 35000,
    }
    for (const [name, quantity] of Object.entries(expected)) expect(total(name), name).toBe(quantity)
  })

  it('keeps unknown quantities as null, with no alcohol and no communal supper', () => {
    const all = [...initial!.items, ...restock!.items]
    expect(all.filter((entry) => entry.quantity === null).map((entry) => entry.name)).toContain('Temperos')
    expect(all.some((entry) => entry.category === 'alcoolicas')).toBe(false)
    expect(all.some((entry) => /ceia/i.test(entry.name))).toBe(false)
  })

  it('flags the water as dispensable when there is a filter', () => {
    const water = [...initial!.items, ...restock!.items].filter((entry) => entry.name === 'Água')
    expect(water).toHaveLength(2)
    for (const entry of water) expect(entry.notes).toMatch(/filtro/)
  })

  it('stores a quantity that is an exact thousandth for every decimal', () => {
    for (const entry of [...initial!.items, ...restock!.items]) if (entry.quantity !== null) expect(Number.isInteger(entry.quantity)).toBe(true)
  })
})

describe('local state changes', () => {
  const first = item({ assigneeIds: ['m1'], state: 'already_have' })
  const second = item()
  const bought = purchase(second.id)
  const base: ShoppingState = { events: [], lists: [], items: [first, second], purchases: [bought], canManage: false }

  it('adds a purchase once and replaces it when it is already known', () => {
    const added = purchase(first.id)
    const once = withPurchase(base, added)
    expect(once.purchases).toEqual([bought, added])
    expect(withPurchase(once, { ...added, total: 2500 }).purchases).toEqual([bought, { ...added, total: 2500 }])
    expect(base.purchases).toEqual([bought])
  })

  it('removes only the given purchase', () => {
    expect(withoutPurchase(base, bought.id).purchases).toEqual([])
    expect(withoutPurchase(base, 'other').purchases).toEqual([bought])
  })

  it('changes the item state and keeps its assignees', () => {
    const next = withItemState(base, first.id, 'active')
    expect(next.items).toEqual([{ ...first, state: 'active' }, second])
  })
})
