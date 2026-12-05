import { useEffect, useRef, useState } from 'react'

const THRESHOLD = 64
const MAX_PULL = 110
const RESISTANCE = 0.5

export function usePullToRefresh(onRefresh: () => void, enabled: boolean): { pull: number; pulling: boolean } {
  const [pull, setPull] = useState(0)
  const [pulling, setPulling] = useState(false)
  const callback = useRef(onRefresh)
  callback.current = onRefresh

  useEffect(() => {
    if (!enabled) return undefined
    let startY = 0
    let startX = 0
    let tracking = false
    let current = 0

    const reset = () => {
      tracking = false
      current = 0
      setPulling(false)
      setPull(0)
    }

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (event.touches.length !== 1 || !touch) return
      if (window.scrollY > 0 || document.querySelector('[aria-modal="true"]')) return
      startY = touch.clientY
      startX = touch.clientX
      tracking = true
      current = 0
    }

    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!tracking || !touch) return
      const dy = touch.clientY - startY
      const dx = touch.clientX - startX
      if (dy <= 0 || window.scrollY > 0 || Math.abs(dx) > dy) {
        if (current > 0) reset()
        else tracking = dy > 0 && window.scrollY <= 0 && Math.abs(dx) <= Math.abs(dy)
        return
      }
      if (event.cancelable) event.preventDefault()
      current = Math.min(dy * RESISTANCE, MAX_PULL)
      setPulling(true)
      setPull(current)
    }

    const onEnd = () => {
      const trigger = tracking && current >= THRESHOLD
      reset()
      if (trigger) callback.current()
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd)
    document.addEventListener('touchcancel', reset)
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', reset)
    }
  }, [enabled])

  return { pull, pulling }
}

export const PULL_THRESHOLD = THRESHOLD
