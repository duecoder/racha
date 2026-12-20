import type { ShoppingState } from '../shared/contract'

const cache = new Map<string, ShoppingState>()

export function readShoppingCache(key: string): ShoppingState | null {
  return cache.get(key) ?? null
}

export function writeShoppingCache(key: string, data: ShoppingState): void {
  cache.set(key, data)
}

export function clearShoppingCache(): void {
  cache.clear()
}
