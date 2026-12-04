import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { EntryInput, PaymentEntry } from '../../shared/contract'
import { api } from '../api'
import { MoneyInput } from '../components/MoneyInput'
import { Sheet } from '../components/Sheet'
import { todayIso } from '../format'
import { closeSheet } from '../router'
import { useApp } from '../store'

type Props = { entryId: string | null; query: URLSearchParams; fallback: string }

export function AcertoSheet({ entryId, query, fallback }: Props) {
  const { state, meId, mutate } = useApp()
  const members = state?.members ?? []
  const existingEntry = state?.entries.find((entry) => entry.id === entryId)
  const existing = existingEntry?.kind === 'payment' ? (existingEntry as PaymentEntry) : null
  const close = () => closeSheet(fallback)

  const [from, setFrom] = useState(existing?.from ?? query.get('from') ?? meId ?? members[0]?.id ?? '')
  const [to, setTo] = useState(
    existing?.to ?? query.get('to') ?? members.find((member) => member.id !== (query.get('from') ?? meId))?.id ?? '',
  )
  const [amount, setAmount] = useState(existing?.amount ?? (Number(query.get('amount')) || 0))
  const [date, setDate] = useState(existing?.date ?? todayIso())
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const valid = from !== '' && to !== '' && from !== to && amount >= 1

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!valid || saving) return
    const input: EntryInput = { kind: 'payment', amount, from, to, date }
    setSaving(true)
    const result = await mutate(
      () => (existing ? api.updateEntry(existing.id, input) : api.createEntry(input)),
      () => void submit(),
    )
    setSaving(false)
    if (result) close()
  }

  const remove = async () => {
    if (!existing || saving) return
    setSaving(true)
    const result = await mutate(
      async () => {
        await api.deleteEntry(existing.id)
        return true
      },
      () => void remove(),
    )
    setSaving(false)
    if (result) close()
  }

  const footer = confirmingDelete ? (
    <div className="flex items-center gap-2">
      <p className="flex-1 text-sm font-medium">Excluir este acerto?</p>
      <button type="button" className="btn-ghost" onClick={() => setConfirmingDelete(false)}>
        Cancelar
      </button>
      <button type="button" className="btn bg-negative-solid text-white hover:bg-negative-solid/90" onClick={() => void remove()} disabled={saving}>
        Excluir
      </button>
    </div>
  ) : (
    <div className="flex items-center gap-2">
      {existing ? (
        <button type="button" className="btn-danger" onClick={() => setConfirmingDelete(true)}>
          <Trash2 size={18} /> Excluir
        </button>
      ) : null}
      <button type="submit" form="payment-form" className="btn-primary flex-1" disabled={!valid || saving}>
        {saving ? 'Salvando...' : 'Registrar acerto'}
      </button>
    </div>
  )

  const options = members.map((member) => (
    <option key={member.id} value={member.id}>
      {member.id === meId ? `${member.name} (você)` : member.name}
    </option>
  ))

  return (
    <Sheet title={existing ? 'Editar acerto' : 'Registrar acerto'} onClose={close} footer={footer}>
      <form id="payment-form" onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="payment-from" className="label">
              De
            </label>
            <select id="payment-from" className="field" value={from} onChange={(event) => setFrom(event.target.value)}>
              {options}
            </select>
          </div>
          <div>
            <label htmlFor="payment-to" className="label">
              Para
            </label>
            <select id="payment-to" className="field" value={to} onChange={(event) => setTo(event.target.value)}>
              {options}
            </select>
          </div>
        </div>
        {from !== '' && from === to ? (
          <p role="alert" className="text-sm text-negative">
            Escolha pessoas diferentes.
          </p>
        ) : null}
        <div>
          <label htmlFor="payment-amount" className="label">
            Valor
          </label>
          <MoneyInput id="payment-amount" label="Valor do acerto" value={amount} onChange={setAmount} large />
        </div>
        <div>
          <label htmlFor="payment-date" className="label">
            Data
          </label>
          <input id="payment-date" type="date" className="field" value={date} onChange={(event) => setDate(event.target.value || todayIso())} />
        </div>
      </form>
    </Sheet>
  )
}
