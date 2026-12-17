import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'

const SWALLOW_MS = 800

type Props = {
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  children: ReactNode
  minWidth?: number
  maxHeightCap?: number
  label: string
}

type Placement = { left: number; width: number; maxHeight: number; top?: number; bottom?: number }

export function Popover({ anchorRef, open, onClose, children, minWidth = 0, maxHeightCap = Infinity, label }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [placement, setPlacement] = useState<Placement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const place = useCallback(() => {
    const anchor = anchorRef.current
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const width = Math.min(Math.max(rect.width, minWidth), viewportWidth - 16)
    const left = Math.min(Math.max(8, rect.left), viewportWidth - width - 8)
    const below = viewportHeight - rect.bottom - 12
    const above = rect.top - 12
    const height = ref.current?.offsetHeight ?? 0
    const openUp = height > below && above > below
    if (openUp) {
      setPlacement({ left, width, maxHeight: Math.max(160, above), bottom: viewportHeight - rect.top + 4 })
    } else {
      setPlacement({ left, width, maxHeight: Math.max(160, below), top: rect.bottom + 4 })
    }
  }, [anchorRef, minWidth])

  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null)
      return
    }
    place()
    const reposition = () => place()
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (ref.current?.contains(target) || anchorRef.current?.contains(target)) return
      onCloseRef.current()
      const swallow = (click: MouseEvent) => {
        click.stopPropagation()
        click.preventDefault()
        release()
      }
      const timer = window.setTimeout(() => release(), SWALLOW_MS)
      const release = () => {
        window.clearTimeout(timer)
        document.removeEventListener('click', swallow, true)
        document.removeEventListener('pointercancel', release, true)
      }
      document.addEventListener('click', swallow, true)
      document.addEventListener('pointercancel', release, true)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, anchorRef])

  if (!open) return null

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className="popover card fixed z-[55] overflow-y-auto overscroll-contain bg-overlay p-1.5 ring-1 ring-white/12 shadow-[0_16px_48px_rgba(0,0,0,0.85)]"
      style={{
        left: placement?.left ?? 0,
        width: placement?.width,
        maxHeight: placement ? Math.min(placement.maxHeight, maxHeightCap) : undefined,
        top: placement?.top,
        bottom: placement?.bottom,
        visibility: placement ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
