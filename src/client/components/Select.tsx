import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Popover } from './Popover'

export type SelectOption = { value: string; label: string }

type Props = {
  id: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  label: string
  disabled?: boolean
}

export function Select({ id, value, options, onChange, label, disabled = false }: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value))
  const [highlight, setHighlight] = useState(selectedIndex)
  const selected = options.find((option) => option.value === value)

  const close = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  const openList = () => {
    setHighlight(selectedIndex)
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, highlight])

  const choose = (index: number) => {
    const option = options[index]
    if (option) onChange(option.value)
    close()
  }

  const onTriggerKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openList()
    }
  }

  const onListKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlight((current) => Math.min(options.length - 1, current + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight((current) => Math.max(0, current - 1))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setHighlight(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setHighlight(options.length - 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(highlight)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        disabled={disabled}
        id={id}
        type="button"
        className="field flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${selected?.label ?? ''}`}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onTriggerKey}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? ''}</span>
        <ChevronDown size={18} className="shrink-0 text-muted" />
      </button>
      <Popover anchorRef={triggerRef} open={open} onClose={close} label={label}>
        <div ref={listRef} role="listbox" tabIndex={-1} aria-label={label} className="outline-none" onKeyDown={onListKey}>
          {options.map((option, index) => (
            <div
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              data-index={index}
              className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 ${
                index === highlight ? 'bg-ink/10' : ''
              }`}
              onPointerEnter={() => setHighlight(index)}
              onClick={() => choose(index)}
            >
              <span className="min-w-0 truncate">{option.label}</span>
              {option.value === value ? <Check size={18} className="shrink-0 text-brand-text" /> : null}
            </div>
          ))}
        </div>
      </Popover>
    </>
  )
}
