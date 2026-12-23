import { useSyncExternalStore } from 'react'

export type Route = { path: string; query: URLSearchParams }

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, '')
  const [pathPart = '', queryPart = ''] = raw.split('?')
  const path = pathPart.startsWith('/') ? pathPart : '/'
  return { path, query: new URLSearchParams(queryPart) }
}

let snapshot = parse()

function subscribe(listener: () => void): () => void {
  const handler = () => {
    snapshot = parse()
    listener()
  }
  window.addEventListener('hashchange', handler)
  return () => window.removeEventListener('hashchange', handler)
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, () => snapshot)
}

export function navigate(path: string): void {
  window.location.hash = path
}

export function replaceRoute(path: string): void {
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${path}`)
  snapshot = parse()
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export const TAB_PATHS = ['/', '/listas', '/pessoas'] as const

export function isTab(path: string): boolean {
  return (TAB_PATHS as readonly string[]).includes(path)
}

export type GroupRoute = { groupId: string; inner: string }

export function parseGroupRoute(path: string): GroupRoute | null {
  const match = /^\/g\/([^/]+)(\/.*)?$/.exec(path)
  if (!match) return null
  return { groupId: decodeURIComponent(match[1]!), inner: match[2] ?? '/' }
}

export function groupPath(groupId: string, inner = '/'): string {
  return `/g/${encodeURIComponent(groupId)}${inner === '/' ? '' : inner}`
}

let activeGroupId: string | null = null

export function setActiveGroup(groupId: string | null): void {
  activeGroupId = groupId
}

export function inGroup(inner: string): string {
  return activeGroupId ? groupPath(activeGroupId, inner) : inner
}

let sheetOpenedFromApp = false

export function openSheet(inner: string): void {
  sheetOpenedFromApp = true
  navigate(inGroup(inner))
}

export function openGlobalSheet(path: string): void {
  sheetOpenedFromApp = true
  navigate(path)
}

export function closeSheet(fallback: string): void {
  if (sheetOpenedFromApp) {
    sheetOpenedFromApp = false
    window.history.back()
    return
  }
  replaceRoute(fallback)
}

let adminOpenedFromApp = false

export function openAdmin(): void {
  adminOpenedFromApp = true
  navigate('/admin')
}

export function closeAdmin(): void {
  if (adminOpenedFromApp) {
    adminOpenedFromApp = false
    window.history.back()
    return
  }
  replaceRoute('/')
}

const listasPlaces = new Map<string, string>()

export function rememberListas(groupId: string, inner: string): void {
  listasPlaces.set(groupId, inner)
}

export function lastListasPlace(groupId: string): string {
  return listasPlaces.get(groupId) ?? '/listas'
}

export type ListasView = { screen: 'home' } | { screen: 'evento'; id: string } | { screen: 'lista'; id: string }

export type ListasSheet =
  | { kind: 'lista-nova' }
  | { kind: 'evento-novo' }
  | { kind: 'modelo' }
  | { kind: 'lista-config'; id: string }
  | { kind: 'evento-config'; id: string }
  | { kind: 'item-novo'; listId: string }
  | { kind: 'item'; listId: string; itemId: string }
  | { kind: 'compra'; listId: string; itemId: string }
  | { kind: 'lancar'; listId: string }
  | { kind: 'preco'; listId: string; itemId: string }

export type ListasRoute = { view: ListasView; sheet: ListasSheet | null; parent: string }

export function parseListas(inner: string): ListasRoute | null {
  if (inner !== '/listas' && !inner.startsWith('/listas/')) return null
  const parts = inner.split('/').slice(2).map(decodeURIComponent)
  const [head, id, action, itemId] = parts
  if (head === undefined) return { view: { screen: 'home' }, sheet: null, parent: '/listas' }
  if (head === 'nova') return { view: { screen: 'home' }, sheet: { kind: 'lista-nova' }, parent: '/listas' }
  if (head === 'evento-novo') return { view: { screen: 'home' }, sheet: { kind: 'evento-novo' }, parent: '/listas' }
  if (head === 'modelo') return { view: { screen: 'home' }, sheet: { kind: 'modelo' }, parent: '/listas' }
  if (head === 'e' && id) {
    const parent = `/listas/e/${encodeURIComponent(id)}`
    const view: ListasView = { screen: 'evento', id }
    if (action === 'config') return { view, sheet: { kind: 'evento-config', id }, parent }
    if (action === 'nova') return { view, sheet: { kind: 'lista-nova' }, parent }
    return { view, sheet: null, parent }
  }
  if (head === 'l' && id) {
    const parent = `/listas/l/${encodeURIComponent(id)}`
    const view: ListasView = { screen: 'lista', id }
    if (action === 'config') return { view, sheet: { kind: 'lista-config', id }, parent }
    if (action === 'preco' && itemId) return { view, sheet: { kind: 'preco', listId: id, itemId }, parent }
    if (action === 'lancar') return { view, sheet: { kind: 'lancar', listId: id }, parent }
    if (action === 'item' && itemId) return { view, sheet: { kind: 'item', listId: id, itemId }, parent }
    if (action === 'item') return { view, sheet: { kind: 'item-novo', listId: id }, parent }
    if (action === 'compra' && itemId) return { view, sheet: { kind: 'compra', listId: id, itemId }, parent }
    return { view, sheet: null, parent }
  }
  return { view: { screen: 'home' }, sheet: null, parent: '/listas' }
}
