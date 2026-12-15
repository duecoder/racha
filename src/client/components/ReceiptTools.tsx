import { Calculator, Camera, Check, Loader2, Plus, ScanText, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatBRL } from '../../shared/money'
import { describeItems, parseReceiptItems, parseReceiptText } from '../../shared/receipt'
import type { ParsedReceipt } from '../../shared/receipt'
import { api } from '../api'
import { ImageError, toReceipt } from '../image'
import { useToast } from '../toast'
import { MoneyInput } from './MoneyInput'

type Item = { id: number; cents: number; label: string; checked: boolean; manual: boolean }

type Scan =
  | { status: 'idle' }
  | { status: 'reading'; progress: number }
  | { status: 'done'; total: number | null; items: number }
  | { status: 'failed' }

type Props = {
  entryId: string | null
  hasReceipt: boolean
  receipt: string | null | undefined
  onReceipt: (next: string | null) => void
  amount: number
  onUseAmount: (cents: number) => void
  itemsMode: boolean
  onItems: (parsed: ParsedReceipt) => void
  description: string
  onSuggestDescription: (text: string) => void
}

const DRAFT_ID = 'sum-draft'

function Viewer({ image, onClose }: { image: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3" onClick={onClose} role="dialog" aria-label="Nota fiscal">
      <img src={image} alt="Foto da nota" className="max-h-full max-w-full rounded-lg object-contain" />
      <button type="button" className="icon-btn absolute top-3 right-3 bg-black/50 text-white" aria-label="Fechar nota" onClick={onClose}>
        <X size={22} />
      </button>
    </div>
  )
}

export function ReceiptTools({ entryId, hasReceipt, receipt, onReceipt, amount, onUseAmount, itemsMode, onItems, description, onSuggestDescription }: Props) {
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const scanId = useRef(0)
  const amountRef = useRef(amount)
  amountRef.current = amount
  const descriptionRef = useRef(description)
  descriptionRef.current = description
  const storeRef = useRef<string | null>(null)
  const nextId = useRef(1)
  const [existing, setExisting] = useState<string | null>(null)
  const [scan, setScan] = useState<Scan>({ status: 'idle' })
  const [items, setItems] = useState<Item[]>([])
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(0)
  const [viewing, setViewing] = useState(false)

  const image = receipt === undefined ? existing : receipt

  useEffect(() => {
    if (!entryId || !hasReceipt) return undefined
    let active = true
    api
      .getReceipt(entryId)
      .then((value) => {
        if (active) setExisting(value)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [entryId, hasReceipt])

  useEffect(() => {
    if (open) panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [open])

  const checked = items.filter((item) => item.checked)
  const sum = checked.reduce((total, item) => total + item.cents, 0)

  const addManual = () => {
    if (draft <= 0) return
    setItems((current) => [...current, { id: nextId.current++, cents: draft, label: '', checked: true, manual: true }])
    setDraft(0)
    document.getElementById(DRAFT_ID)?.focus()
  }

  const toggle = (id: number) => setItems((current) => current.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)))
  const remove = (id: number) => setItems((current) => current.filter((item) => item.id !== id))

  const useSum = () => {
    if (sum <= 0) return
    onUseAmount(sum)
    if (descriptionRef.current.trim() === '') {
      const suggestion = describeItems(
        checked.filter((item) => !item.manual).map((item) => item.label),
        storeRef.current,
      )
      if (suggestion) onSuggestDescription(suggestion)
    }
    setOpen(false)
  }

  const read = async (dataUrl: string) => {
    const id = ++scanId.current
    setScan({ status: 'reading', progress: 0 })
    try {
      const { readReceiptText } = await import('../ocr')
      const text = await readReceiptText(dataUrl, (progress) => {
        if (id === scanId.current) setScan({ status: 'reading', progress })
      })
      if (id !== scanId.current) return
      const parsed = parseReceiptItems(text)
      if (parsed.items.length > 0) {
        setScan({ status: 'done', total: parsed.total, items: parsed.items.length })
        onItems(parsed)
        if (descriptionRef.current.trim() === '') {
          const suggestion = describeItems(
            parsed.items.map((item) => item.name),
            parsed.store,
          )
          if (suggestion) onSuggestDescription(suggestion)
        }
        return
      }
      if (itemsMode) {
        setScan({ status: 'failed' })
        return
      }
      const result = parseReceiptText(text)
      const detected = result.candidates
        .filter((candidate) => candidate.cents !== result.total)
        .map((candidate): Item => ({ id: nextId.current++, cents: candidate.cents, label: candidate.label, checked: false, manual: false }))
      setItems((current) => [...current.filter((item) => item.manual), ...detected])
      setScan({ status: 'done', total: result.total, items: 0 })
      storeRef.current = result.store
      if (result.total !== null) {
        if (amountRef.current === 0) onUseAmount(result.total)
        if (descriptionRef.current.trim() === '') {
          const suggestion = describeItems(
            detected.map((item) => item.label),
            result.store,
          )
          if (suggestion) onSuggestDescription(suggestion)
        }
      } else {
        setOpen(true)
      }
    } catch {
      if (id !== scanId.current) return
      setScan({ status: 'failed' })
      setOpen(true)
    }
  }

  const pick = async (file: File | undefined) => {
    if (!file) return
    try {
      const dataUrl = await toReceipt(file)
      onReceipt(dataUrl)
      void read(dataUrl)
    } catch (error) {
      toast.show(error instanceof ImageError ? error.message : 'Não consegui usar essa foto.', { tone: 'error' })
    }
  }

  const dropReceipt = () => {
    scanId.current += 1
    setScan({ status: 'idle' })
    setItems((current) => current.filter((item) => item.manual))
    setExisting(null)
    onReceipt(null)
  }

  const total = scan.status === 'done' ? scan.total : null

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <button type="button" className="btn-soft flex-1" onClick={() => fileRef.current?.click()}>
          <Camera size={18} /> {image ? 'Trocar nota' : 'Foto da nota'}
        </button>
        {itemsMode ? null : (
          <button type="button" className="btn-soft flex-1" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <Calculator size={18} /> Somar valores
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void pick(file)
          }}
        />
      </div>

      {image || (entryId && hasReceipt && receipt !== null) ? (
        <div className="card flex items-center gap-3 p-2.5">
          <button
            type="button"
            className="size-14 shrink-0 overflow-hidden rounded-lg bg-raised"
            onClick={() => image && setViewing(true)}
            aria-label="Ver nota"
          >
            {image ? <img src={image} alt="" className="size-full object-cover" /> : <Loader2 size={20} className="m-auto animate-spin text-muted" />}
          </button>
          <div className="min-w-0 flex-1 text-sm" aria-live="polite">
            {scan.status === 'reading' ? (
              <p className="flex items-center gap-2 text-muted">
                <ScanText size={16} className="shrink-0 animate-pulse" />
                Lendo os valores… {Math.round(scan.progress * 100)}%
              </p>
            ) : scan.status === 'done' && scan.items > 0 ? (
              <p className="flex items-center gap-2 font-medium text-positive">
                <Check size={16} className="shrink-0" /> Li {scan.items} {scan.items === 1 ? 'item' : 'itens'}. Confira e marque quem consumiu.
              </p>
            ) : total !== null && total === amount ? (
              <p className="flex items-center gap-2 font-medium text-positive">
                <Check size={16} className="shrink-0" /> Total da nota: {formatBRL(total)}
              </p>
            ) : total !== null ? (
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 font-medium">Total da nota: {formatBRL(total)}</p>
                <button type="button" className="btn-soft min-h-9 px-3 text-sm" onClick={() => onUseAmount(total)}>
                  Usar
                </button>
              </div>
            ) : scan.status === 'done' ? (
              <p className="text-muted">Não achei o total. Toque nos valores que quer somar.</p>
            ) : scan.status === 'failed' ? (
              <p className="text-muted">{itemsMode ? 'Não consegui ler os itens. Adicione à mão.' : 'Não consegui ler a nota. Some os valores à mão.'}</p>
            ) : (
              <p className="text-muted">Nota anexada</p>
            )}
          </div>
          <button type="button" className="icon-btn shrink-0 text-muted hover:bg-ink/6" aria-label="Remover nota" onClick={dropReceipt}>
            <X size={20} />
          </button>
        </div>
      ) : null}

      {open && !itemsMode ? (
        <section ref={panelRef} className="card scroll-mb-24 space-y-3 p-3" aria-label="Somar valores">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Somar valores</h3>
            <button type="button" className="icon-btn -my-2 -mr-2 text-muted hover:bg-ink/6" aria-label="Fechar soma" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <div
            className="flex gap-2"
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              addManual()
            }}
          >
            <div className="min-w-0 flex-1">
              <MoneyInput id={DRAFT_ID} label="Valor para somar" value={draft} onChange={setDraft} />
            </div>
            <button type="button" className="btn-primary shrink-0 px-4" onClick={addManual} disabled={draft <= 0} aria-label="Adicionar valor">
              <Plus size={20} />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-muted">
              Soma{checked.length > 0 ? ` (${checked.length})` : ''}
              <span className="block text-xl font-bold text-ink">{formatBRL(sum)}</span>
            </p>
            <button type="button" className="btn-primary shrink-0" disabled={sum <= 0} onClick={useSum}>
              Usar {sum > 0 ? formatBRL(sum) : 'valor'}
            </button>
          </div>

          {items.length > 0 ? (
            <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-control bg-bg/50">
              {items.map((item) => (
                <li key={item.id} className="flex min-h-11 items-center gap-3 px-3">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                    <input type="checkbox" className="size-5 shrink-0 accent-brand" checked={item.checked} onChange={() => toggle(item.id)} />
                    <span className="min-w-0 flex-1 truncate text-sm text-muted">{item.manual ? 'Digitado' : item.label || 'Da nota'}</span>
                    <span className="shrink-0 text-[15px] font-semibold">{formatBRL(item.cents)}</span>
                  </label>
                  {item.manual ? (
                    <button type="button" className="icon-btn -mr-2 size-9 text-muted hover:bg-ink/6" aria-label="Remover valor" onClick={() => remove(item.id)}>
                      <X size={16} />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Digite um valor e toque em + para ir somando.</p>
          )}
        </section>
      ) : null}

      {viewing && image ? <Viewer image={image} onClose={() => setViewing(false)} /> : null}
    </div>
  )
}
