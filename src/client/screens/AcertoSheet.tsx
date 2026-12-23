import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { EntryInput, PaymentEntry } from '../../shared/contract'
import { api } from '../api'
import { ProofField } from '../components/ProofField'
import { PixCard } from '../components/PixCard'
import { DatePicker } from '../components/DatePicker'
import { MoneyInput } from '../components/MoneyInput'
import { Select } from '../components/Select'
import { Sheet, useSheetClose } from '../components/Sheet'
import { todayIso } from '../format'
import { useApp } from '../store'
import { useToast } from '../toast'
import { useDraftId } from '../useDraftId'

type Props = { entryId: string | null; query: URLSearchParams; fallback: string }

export function AcertoSheet({ entryId, query, fallback }: Props) {
  const { state, meId, mutate } = useApp()
  const members = state?.members ?? []
  const existingEntry = state?.entries.find((entry) => entry.id === entryId)
  const existing = existingEntry?.kind === 'payment' ? (existingEntry as PaymentEntry) : null
  const toast = useToast()
  const draft = useDraftId()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const readOnly = existing?.canEdit === false

  const [from, setFrom] = useState(existing?.from ?? query.get('from') ?? meId ?? members[0]?.id ?? '')
  const [to, setTo] = useState(
    existing?.to ?? query.get('to') ?? members.find((member) => member.id !== (query.get('from') ?? meId))?.id ?? '',
  )
  const [amount, setAmount] = useState(existing?.amount ?? (Number(query.get('amount')) || 0))
  const [date, setDate] = useState(existing?.date ?? todayIso())
  const [proof, setProof] = useState<string | null | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const payee = members.find((member) => member.id === to)
  const valid = from !== '' && to !== '' && from !== to && amount >= 1

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!valid || saving) return
    const input: EntryInput = { kind: 'payment', amount, from, to, date }
    setSaving(true)
    const result = await mutate(
      async () => {
        const entry = existing ? await api.updateEntry(existing.id, input) : await draft.send((id) => api.createEntry(id, input))
        if (proof !== undefined) {
          try {
            if (proof === null) await api.removeReceipt(entry.id)
            else await api.setReceipt(entry.id, proof)
          } catch {
            toast.show('Acerto salvo, mas não foi possível enviar o comprovante.', { tone: 'error' })
          }
        }
        return entry
      },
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

  const editFooter = confirmingDelete ? (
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
        {saving ? 'Salvando...' : existing ? 'Salvar' : 'Registrar acerto'}
      </button>
    </div>
  )

  const options = members.map((member) => ({ value: member.id, label: member.id === meId ? `${member.name} (você)` : member.name }))

  const footer = readOnly ? (
    <p className="text-center text-sm text-muted">Só quem criou pode editar ou excluir.</p>
  ) : (
    editFooter
  )

  return (
    <Sheet title={existing ? 'Editar acerto' : 'Novo acerto'} onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      {payee?.pix && payee.id !== meId ? (
        <div className="mb-4">
          <PixCard name={payee.name} pix={payee.pix} amount={amount} />
        </div>
      ) : null}
      <fieldset disabled={readOnly} className="contents">
      <form id="payment-form" onSubmit={(event) => void submit(event)} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor="payment-from" className="label">
              De
            </label>
            <Select id="payment-from" label="De" value={from} onChange={setFrom} options={options} />
          </div>
          <div className="min-w-0">
            <label htmlFor="payment-to" className="label">
              Para
            </label>
            <Select id="payment-to" label="Para" value={to} onChange={setTo} options={options} />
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
          <DatePicker id="payment-date" label="Data" value={date} onChange={setDate} />
        </div>
        <ProofField entryId={existing?.id ?? null} hasProof={existing?.hasReceipt === true} proof={proof} onProof={setProof} disabled={readOnly} />
      </form>
      </fieldset>
    </Sheet>
  )
}
