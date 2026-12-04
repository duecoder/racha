import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

type Props = {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

const FOCUSABLE = 'input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled])'

export function Sheet({ title, onClose, children, footer }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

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
      if (origin && document.contains(origin)) origin.focus({ preventScroll: true })
    }
  }, [])

  return (
    <div className="fixed inset-0 z-40">
      <div className="sheet-backdrop absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} className="sheet-panel" role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-center justify-between border-b border-line px-4 py-2 lg:px-5">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" className="icon-btn hover:bg-ink/5" onClick={onClose} aria-label="Fechar">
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
