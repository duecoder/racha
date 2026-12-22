import { X } from 'lucide-react'
import { useState } from 'react'
import { todayIso } from '../format'
import { DatePicker } from './DatePicker'

export function OptionalDate({ id, value, onChange, label }: { id: string; value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div>
      <span className="label" id={`${id}-label`}>
        {label}
      </span>
      {value === '' ? (
        <button type="button" id={id} className="field text-left text-muted" onClick={() => onChange(todayIso())}>
          Sem data · toque para definir
        </button>
      ) : (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <DatePicker id={id} value={value} onChange={onChange} label={label} />
          </div>
          <button type="button" className="icon-btn shrink-0 bg-raised hover:bg-overlay" aria-label={`Remover ${label.toLowerCase()}`} onClick={() => onChange('')}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  )
}

export function ConfirmAction({ label, confirmLabel, note, onConfirm, disabled = false }: { label: string; confirmLabel: string; note?: string; onConfirm: () => void; disabled?: boolean }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" className="btn-danger w-full" disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  }
  return (
    <div className="space-y-2">
      {note ? <p className="px-1 text-center text-[13px] text-muted">{note}</p> : null}
      <div className="flex gap-2">
        <button type="button" className="btn-ghost flex-1" onClick={() => setAsking(false)}>
          Cancelar
        </button>
        <button type="button" className="btn flex-1 bg-negative-solid text-white" disabled={disabled} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </div>
  )
}
