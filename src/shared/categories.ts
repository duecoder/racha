export const CATEGORIES = [
  { id: 'mercado', label: 'Mercado' },
  { id: 'restaurante', label: 'Restaurante' },
  { id: 'bar', label: 'Bar' },
  { id: 'transporte', label: 'Transporte' },
  { id: 'hospedagem', label: 'Hospedagem' },
  { id: 'lazer', label: 'Lazer' },
  { id: 'outros', label: 'Outros' },
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']

export const CATEGORY_IDS = CATEGORIES.map((category) => category.id) as [CategoryId, ...CategoryId[]]

export function categoryLabel(id: CategoryId): string {
  return CATEGORIES.find((category) => category.id === id)?.label ?? 'Outros'
}

export function isCategory(value: unknown): value is CategoryId {
  return typeof value === 'string' && (CATEGORY_IDS as readonly string[]).includes(value)
}
