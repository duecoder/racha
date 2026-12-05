import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

type ToastTone = 'info' | 'error'
type ToastItem = { id: number; message: string; tone: ToastTone; actionLabel?: string; onAction?: () => void }
type ShowOptions = { tone?: ToastTone; actionLabel?: string; onAction?: () => void }

type ToastApi = { show: (message: string, options?: ShowOptions) => void }

const ToastContext = createContext<ToastApi>({ show: () => undefined })

export function useToast(): ToastApi {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counter = useRef(0)

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id))
  }, [])

  const show = useCallback(
    (message: string, options: ShowOptions = {}) => {
      counter.current += 1
      const id = counter.current
      setItems((current) => [...current.slice(-2), { id, message, tone: options.tone ?? 'info', ...options }])
      window.setTimeout(() => dismiss(id), options.onAction ? 8000 : 3500)
    },
    [dismiss],
  )

  const value = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 px-4 pb-[calc(env(safe-area-inset-bottom)+88px)] lg:pb-6"
        role="status"
        aria-live="polite"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={`toast pointer-events-auto flex max-w-md items-center gap-3 rounded-card px-4 py-3 text-sm text-white shadow-float ${
              item.tone === 'error' ? 'bg-negative-solid' : 'border border-line bg-overlay'
            }`}
          >
            <span>{item.message}</span>
            {item.actionLabel && item.onAction ? (
              <button
                type="button"
                className="min-h-11 shrink-0 rounded-lg px-2 font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-white"
                onClick={() => {
                  item.onAction?.()
                  dismiss(item.id)
                }}
              >
                {item.actionLabel}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
