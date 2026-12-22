import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { closeSheet } from '../router'
import type { ReactNode } from 'react'

const CLOSE_FALLBACK_MS = 320

export function useSheetClose(fallback: string): { closing: boolean; close: () => void; onClosed: () => void } {
  const [closing, setClosing] = useState(false)
  const close = useCallback(() => setClosing(true), [])
  const onClosed = useCallback(() => closeSheet(fallback), [fallback])
  return { closing, close, onClosed }
}

type Props = {
  title: string
  onClose: () => void
  closing?: boolean
  onClosed?: () => void
  children: ReactNode
  footer?: ReactNode
}

const FOCUSABLE = 'input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled])'

export function Sheet({ title, onClose, closing = false, onClosed, children, footer }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed
  const finishedRef = useRef(false)

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    onClosedRef.current?.()
  }, [])

  useEffect(() => {
    if (!closing) return undefined
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return undefined
    }
    const timer = window.setTimeout(finish, CLOSE_FALLBACK_MS)
    return () => window.clearTimeout(timer)
  }, [closing, finish])

  useEffect(() => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.dataset.sheet = 'open'

    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true })
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      delete document.body.dataset.sheet
      if (origin && document.contains(origin)) origin.focus({ preventScroll: true })
    }
  }, [])

  return (
    <div className="fixed inset-0 z-40" data-closing={closing ? 'true' : undefined}>
      <div className="sheet-backdrop absolute inset-0 bg-black/60" onClick={closing ? undefined : onClose} aria-hidden="true" />
      <div ref={panelRef} className="sheet-panel" role="dialog" aria-modal="true" aria-label={title}
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) finish()
        }}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-2 lg:px-5">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" className="icon-btn hover:bg-ink/6" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 lg:px-5">{children}</div>
        {footer ? (
          <div className="border-t border-line px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)] lg:px-5">{footer}</div>
        ) : null}
      </div>
    </div>
  )
}
