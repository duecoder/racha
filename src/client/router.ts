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

let sheetOpenedFromApp = false

export function openSheet(path: string): void {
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
