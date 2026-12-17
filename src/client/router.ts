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

export const TAB_PATHS = ['/', '/atividade', '/pessoas'] as const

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
