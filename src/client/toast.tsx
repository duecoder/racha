import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

type ToastTone = 'info' | 'error'
type ToastItem = { id: number; message: string; tone: ToastTone; actionLabel?: string; onAction?: () => void }
type ShowOptions = { tone?: ToastTone; actionLabel?: string; onAction?: () => void }

type ToastApi = { show: (message: string, options?: ShowOptions) => void }

const ToastContext = createContext<ToastApi>({ show: () => undefined })

const MAX_TOASTS = 5
const VISIBLE_BEHIND = 2
const COLLAPSED_MS = 4000
const EXPANDED_MS = 10000

export function useToast(): ToastApi {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const [expanded, setExpanded] = useState(false)
  const counter = useRef(0)
  const timers = useRef(new Map<number, number>())
  const expandTimer = useRef<number | null>(null)

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer !== undefined) window.clearTimeout(timer)
    timers.current.delete(id)
  }, [])

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id)
      setItems((current) => current.filter((item) => item.id !== id))
    },
    [clearTimer],
  )

  const schedule = useCallback(
    (id: number, ms: number) => {
      clearTimer(id)
      timers.current.set(id, window.setTimeout(() => dismiss(id), ms))
    },
    [clearTimer, dismiss],
  )

  const show = useCallback(
    (message: string, options: ShowOptions = {}) => {
      counter.current += 1
      const id = counter.current
      setItems((current) => [...current.slice(-(MAX_TOASTS - 1)), { id, message, tone: options.tone ?? 'info', ...options }])
      schedule(id, options.onAction ? 8000 : COLLAPSED_MS)
    },
    [schedule],
  )

  const collapse = useCallback(() => {
    if (expandTimer.current !== null) window.clearTimeout(expandTimer.current)
    expandTimer.current = null
    setExpanded(false)
  }, [])

  const clearAll = useCallback(() => {
    for (const id of [...timers.current.keys()]) clearTimer(id)
    setItems([])
    collapse()
  }, [clearTimer, collapse])

  const expand = useCallback(() => {
    for (const id of [...timers.current.keys()]) clearTimer(id)
    setExpanded(true)
    if (expandTimer.current !== null) window.clearTimeout(expandTimer.current)
    expandTimer.current = window.setTimeout(() => setExpanded(false), EXPANDED_MS)
  }, [clearTimer])

  const open = expanded && items.length > 1

  useEffect(() => {
    if (open) return
    for (const item of items) if (!timers.current.has(item.id)) schedule(item.id, COLLAPSED_MS)
  }, [open, items, schedule])

  useEffect(() => {
    if (items.length < 2 && expanded) collapse()
  }, [items.length, expanded, collapse])

  const value = useMemo(() => ({ show }), [show])

  const toastClass = (item: ToastItem) =>
    `toast flex w-full max-w-md items-center gap-3 rounded-card px-4 py-3 text-sm text-white shadow-float ${
      item.tone === 'error' ? 'bg-negative-solid' : 'border border-line bg-overlay'
    }`

  const action = (item: ToastItem) =>
    item.actionLabel && item.onAction ? (
      <button
        type="button"
        className="min-h-11 shrink-0 rounded-lg px-2 font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-white"
        onClick={(event) => {
          event.stopPropagation()
          item.onAction?.()
          dismiss(item.id)
        }}
      >
        {item.actionLabel}
      </button>
    ) : null

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="toast-host pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center px-4 pb-[calc(env(safe-area-inset-bottom)+88px)] lg:pb-6"
        role="status"
        aria-live="polite"
      >
        {open ? (
          <div className="pointer-events-auto flex w-full max-w-md flex-col gap-2">
            <div className="toast flex items-center justify-between rounded-full border border-line bg-overlay py-0.5 pr-1.5 pl-4 text-sm text-white shadow-float">
              <span className="font-semibold">{items.length} avisos</span>
              <span className="flex gap-1">
                <button type="button" className="min-h-11 rounded-lg px-3 font-semibold text-white focus-visible:outline-2 focus-visible:outline-white" onClick={clearAll}>
                  Limpar
                </button>
                <button type="button" className="min-h-11 rounded-lg px-3 font-semibold text-white focus-visible:outline-2 focus-visible:outline-white" onClick={collapse}>
                  Recolher
                </button>
              </span>
            </div>
            {items.map((item) => (
              <div key={item.id} className={toastClass(item)}>
                <span className="min-w-0 flex-1">{item.message}</span>
                {action(item)}
              </div>
            ))}
          </div>
        ) : items.length > 0 ? (
          <div
            className="pointer-events-auto grid w-full max-w-md"
            onClick={items.length > 1 ? expand : undefined}
            aria-label={items.length > 1 ? `${items.length} avisos, toque para ver todos` : undefined}
          >
            {items.map((item, index) => {
              const depth = items.length - 1 - index
              const hidden = depth > VISIBLE_BEHIND
              return (
                <div
                  key={item.id}
                  className={`${toastClass(item)} col-start-1 row-start-1 self-end transition-[transform,opacity] duration-200 ease-out`}
                  style={{
                    transform: `translateY(${-depth * 10}px) scale(${1 - depth * 0.05})`,
                    opacity: hidden ? 0 : 1 - depth * 0.2,
                    zIndex: index,
                    transformOrigin: 'bottom center',
                  }}
                >
                  <span className="min-w-0 flex-1">{item.message}</span>
                  {depth === 0 ? (
                    <>
                      {items.length > 1 ? <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold">+{items.length - 1}</span> : null}
                      {action(item)}
                    </>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  )
}
