import { Minus, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { CATEGORIES } from '../../shared/categories'
import type { CategoryId } from '../../shared/categories'
import { LIMITS } from '../../shared/contract'
import type { EntryInput, ExpenseEntry } from '../../shared/contract'
import { splitItems } from '../../shared/items'
import { formatBRL } from '../../shared/money'
import type { ParsedReceipt } from '../../shared/receipt'
import { checkExact, checkWeights, splitEqual, splitWeighted, sumShares } from '../../shared/split'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { DatePicker } from '../components/DatePicker'
import { ItemsSplit, newItemKey } from '../components/ItemsSplit'
import type { DraftItem } from '../components/ItemsSplit'
import { MoneyInput } from '../components/MoneyInput'
import { ReceiptTools } from '../components/ReceiptTools'
import { Select } from '../components/Select'
import { Sheet, useSheetClose } from '../components/Sheet'
import { todayIso } from '../format'
import { useToast } from '../toast'
import { useDraftId } from '../useDraftId'
import { useApp } from '../store'

type Mode = 'equal' | 'exact' | 'weights' | 'items'

function Segmented({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const option = (value: Mode, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={mode === value}
      onClick={() => onChange(value)}
      className={`min-h-11 flex-1 rounded-lg text-[15px] font-semibold ${
        mode === value ? 'bg-surface text-brand-text shadow-sm' : 'text-muted hover:text-ink'
      }`}
    >
      {label}
    </button>
  )
  return (
    <div role="radiogroup" aria-label="Tipo de divisão" className="flex gap-1 rounded-xl bg-ink/10 p-1">
      {option('equal', 'Igual')}
      {option('exact', 'Valores')}
      {option('weights', 'Pesos')}
      {option('items', 'Itens')}
    </div>
  )
}

export function DespesaSheet({ entryId, fallback }: { entryId: string | null; fallback: string }) {
  const { state, meId, mutate } = useApp()
  const toast = useToast()
  const draft = useDraftId()
  const existing = useMemo(() => {
    const found = state?.entries.find((entry) => entry.id === entryId)
    return found?.kind === 'expense' ? (found as ExpenseEntry) : null
  }, [state, entryId])

  const members = state?.members ?? []
  const { closing, close, onClosed } = useSheetClose(fallback)
  const readOnly = existing?.canEdit === false

  const [description, setDescription] = useState(existing?.description ?? '')
  const [category, setCategory] = useState<CategoryId | null>(existing?.category ?? null)
  const [amount, setAmount] = useState(existing?.amount ?? 0)
  const [paidBy, setPaidBy] = useState(existing?.paidBy ?? meId ?? members[0]?.id ?? '')
  const [date, setDate] = useState(existing?.date ?? todayIso())
  const [mode, setMode] = useState<Mode>(existing?.splitMode ?? 'equal')
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(existing ? existing.shares.map((share) => share.memberId) : members.map((member) => member.id)),
  )
  const [exact, setExact] = useState<Record<string, number>>(() =>
    existing?.splitMode === 'exact' ? Object.fromEntries(existing.shares.map((share) => [share.memberId, share.amount])) : {},
  )
  const [weights, setWeights] = useState<Record<string, number>>(() =>
    existing?.splitMode === 'weights'
      ? Object.fromEntries(existing.shares.map((share) => [share.memberId, share.weight ?? 0]))
      : {},
  )
  const [items, setItems] = useState<DraftItem[]>(() =>
    (existing?.items ?? []).map((item) => ({ key: newItemKey(), name: item.name, amount: item.amount, memberIds: item.memberIds })),
  )
  const [serviceFee, setServiceFee] = useState(existing?.serviceFee ?? 0)
  const [discount, setDiscount] = useState(existing?.discount ?? 0)
  const [receiptTotal, setReceiptTotal] = useState<number | null>(null)
  const [receipt, setReceipt] = useState<string | null | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const selectedIds = members.filter((member) => selected.has(member.id)).map((member) => member.id)
  const equalShares = splitEqual(amount, selectedIds)
  const exactShares = members.map((member) => ({ memberId: member.id, amount: exact[member.id] ?? 0 }))
  const exactCheck = checkExact(amount, exactShares)
  const difference = amount - sumShares(exactShares)
  const weightEntries = members.map((member) => ({ memberId: member.id, weight: weights[member.id] ?? 0 }))
  const weightCheck = checkWeights(weightEntries)
  const weightShares = splitWeighted(amount, weightEntries)
  const weightTotal = weightEntries.reduce((sum, item) => sum + item.weight, 0)

  const itemsResult = splitItems({
    items: items.map((item) => ({ id: item.key, name: item.name, amount: item.amount, memberIds: item.memberIds })),
    serviceFee,
    discount,
    memberIds: members.map((member) => member.id),
  })
  const itemsValid = itemsResult.ok && items.every((item) => item.name.trim().length > 0)
  const total = mode === 'items' ? (itemsResult.ok ? itemsResult.total : 0) : amount

  const valid =
    description.trim().length > 0 &&
    paidBy !== '' &&
    (mode === 'items'
      ? itemsValid
      : amount >= 1 &&
        (mode === 'equal' ? selectedIds.length > 0 : mode === 'weights' ? weightCheck.ok : exactCheck.ok))

  const readItems = (parsed: ParsedReceipt) => {
    const everyone = members.map((member) => member.id)
    setItems(parsed.items.map((item) => ({ key: newItemKey(), name: item.name, amount: item.cents, memberIds: everyone })))
    setServiceFee(parsed.serviceFee)
    setDiscount(parsed.discount)
    setReceiptTotal(parsed.total)
    setMode('items')
  }

  const changeMode = (next: Mode) => {
    if (next === 'items' && items.length === 0) {
      setItems([{ key: newItemKey(), name: description.trim().slice(0, LIMITS.itemNameMax), amount, memberIds: members.map((member) => member.id) }])
    }
    if (mode === 'items' && itemsResult.ok) {
      setAmount(itemsResult.total)
      if (next === 'exact' && sumShares(exactShares) === 0) {
        setExact(Object.fromEntries(itemsResult.shares.map((share) => [share.memberId, share.amount])))
      }
      if (next === 'equal') setSelected(new Set(itemsResult.shares.map((share) => share.memberId)))
    }
    if (next === 'exact' && mode === 'equal' && sumShares(exactShares) === 0 && selectedIds.length > 0) {
      setExact(Object.fromEntries(equalShares.map((share) => [share.memberId, share.amount])))
    }
    if (next === 'weights' && weightTotal === 0) {
      setWeights(Object.fromEntries(members.map((member) => [member.id, 1])))
    }
    setMode(next)
  }

  const setWeight = (id: string, value: number) => {
    setWeights((current) => ({ ...current, [id]: Math.max(0, Math.min(LIMITS.weightMax, value)) }))
  }

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!valid || saving) return
    const input: EntryInput = {
      kind: 'expense',
      description: description.trim(),
      amount: total,
      paidBy,
      date,
      category,
      split:
        mode === 'items'
          ? {
              mode: 'items',
              items: items.map((item) => ({ name: item.name.trim(), amount: item.amount, memberIds: item.memberIds })),
              serviceFee,
              discount,
            }
          : mode === 'equal'
          ? { mode: 'equal', memberIds: selectedIds }
          : mode === 'weights'
            ? { mode: 'weights', weights: weightEntries.filter((item) => item.weight > 0) }
            : { mode: 'exact', shares: exactShares.filter((share) => share.amount > 0) },
    }
    setSaving(true)
    const result = await mutate(
      async () => {
        const entry = existing ? await api.updateEntry(existing.id, input) : await draft.send((id) => api.createEntry(id, input))
        if (receipt !== undefined) {
          try {
            if (receipt === null) await api.removeReceipt(entry.id)
            else await api.setReceipt(entry.id, receipt)
          } catch {
            toast.show('Despesa salva, mas não foi possível enviar a foto da nota.', { tone: 'error' })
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

  const perPerson = (() => {
    if (equalShares.length === 0 || amount === 0) return null
    const values = [...new Set(equalShares.map((share) => share.amount))].sort((a, b) => b - a)
    return values.map(formatBRL).join(' ou ')
  })()

  let footerNote: string | null = null
  let footerTone = 'text-muted'
  if (mode === 'exact' && amount > 0) {
    if (difference > 0) footerNote = `Faltam ${formatBRL(difference)}`
    else if (difference < 0) footerNote = `Passou ${formatBRL(-difference)}`
    else footerNote = 'Fechou'
    footerTone = difference === 0 ? 'text-positive' : 'text-negative'
  }

  if (mode === 'items' && items.some((item) => item.memberIds.length === 0)) {
    footerNote = 'Há itens sem ninguém marcado'
    footerTone = 'text-negative'
  }

  if (mode === 'weights' && weightTotal > 0) {
    footerNote = `${weightTotal} ${weightTotal === 1 ? 'peso' : 'pesos'} no total`
  }

  if (!readOnly && footerNote === null && !valid) {
    if (description.trim().length === 0) footerNote = 'Falta o nome da despesa'
    else if (mode === 'items' && items.some((item) => item.name.trim().length === 0)) footerNote = 'Há itens sem nome'
  }

  const editFooter = confirmingDelete ? (
    <div className="flex items-center gap-2">
      <p className="flex-1 text-sm font-medium">Excluir esta despesa?</p>
      <button type="button" className="btn-ghost" onClick={() => setConfirmingDelete(false)}>
        Cancelar
      </button>
      <button type="button" className="btn bg-negative-solid text-white hover:bg-negative-solid/90" onClick={() => void remove()} disabled={saving}>
        Excluir
      </button>
    </div>
  ) : (
    <div className="space-y-2">
      {footerNote ? (
        <p className={`text-center text-sm font-semibold ${footerTone}`} aria-live="polite">
          {footerNote}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        {existing ? (
          <button type="button" className="btn-danger" onClick={() => setConfirmingDelete(true)}>
            <Trash2 size={18} /> Excluir
          </button>
        ) : null}
        <button type="submit" form="expense-form" className="btn-primary flex-1" disabled={!valid || saving}>
          {saving ? 'Salvando...' : existing ? 'Salvar' : 'Adicionar despesa'}
        </button>
      </div>
    </div>
  )

  const footer = readOnly ? (
    <p className="text-center text-sm text-muted">Só quem criou pode editar ou excluir.</p>
  ) : (
    editFooter
  )

  return (
    <Sheet title={existing ? 'Editar despesa' : 'Nova despesa'} onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <fieldset disabled={readOnly} className="contents">
      <form id="expense-form" onSubmit={(event) => void submit(event)} className="space-y-4">
        <div>
          <label htmlFor="expense-amount" className="label">
            {mode === 'items' ? 'Total dos itens' : 'Valor'}
          </label>
          {mode === 'items' ? (
            <output
              id="expense-amount"
              aria-live="polite"
              className="flex min-h-16 w-full items-center justify-center rounded-xl border border-line bg-surface px-3 text-4xl font-bold tracking-tight"
            >
              {formatBRL(total)}
            </output>
          ) : (
            <MoneyInput id="expense-amount" label="Valor da despesa" value={amount} onChange={setAmount} large />
          )}
        </div>
        <ReceiptTools
          entryId={existing?.id ?? null}
          hasReceipt={existing?.hasReceipt === true}
          receipt={receipt}
          onReceipt={setReceipt}
          amount={total}
          onUseAmount={setAmount}
          itemsMode={mode === 'items'}
          onItems={readItems}
        />
        <div>
          <label htmlFor="expense-description" className="label">
            Descrição
          </label>
          <input
            id="expense-description"
            className="field"
            value={description}
            maxLength={80}
            enterKeyHint="next"
            autoComplete="off"
            placeholder="Ex.: Mercado"
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div>
          <span className="label">Categoria (opcional)</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Categoria">
            {CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={category === item.id}
                disabled={readOnly}
                className={`min-h-9 rounded-full px-3.5 text-sm font-semibold ${
                  category === item.id ? 'bg-brand text-on-brand' : 'bg-raised text-muted hover:bg-overlay'
                }`}
                onClick={() => setCategory(category === item.id ? null : item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label htmlFor="expense-paid-by" className="label">
              Pago por
            </label>
            <Select
              id="expense-paid-by"
              label="Pago por"
              value={paidBy}
              onChange={setPaidBy}
              options={members.map((member) => ({ value: member.id, label: member.id === meId ? `${member.name} (você)` : member.name }))}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="expense-date" className="label">
              Data
            </label>
            <DatePicker id="expense-date" label="Data" value={date} onChange={setDate} />
          </div>
        </div>

        <div className="space-y-3">
          <span className="label">Dividir</span>
          <Segmented mode={mode} onChange={changeMode} />
          {mode === 'equal' ? (
            <div className="space-y-2">
              <ul className="card divide-y divide-line overflow-hidden">
                {members.map((member) => (
                  <li key={member.id}>
                    <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 hover:bg-ink/[0.03]">
                      <input
                        type="checkbox"
                        className="size-5 accent-brand"
                        checked={selected.has(member.id)}
                        onChange={() => toggle(member.id)}
                      />
                      <Avatar name={member.name} src={member.avatar} size={32} />
                      <span className="flex-1">{member.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between text-sm">
                <button
                  type="button"
                  className="min-h-11 font-semibold text-brand-text"
                  onClick={() => setSelected(new Set(selected.size === members.length ? [] : members.map((member) => member.id)))}
                >
                  {selected.size === members.length ? 'Desmarcar todos' : 'Marcar todos'}
                </button>
                <span className="text-muted" aria-live="polite">
                  {perPerson ? `${perPerson} por pessoa` : selectedIds.length === 0 ? 'Marque alguém' : ''}
                </span>
              </div>
            </div>
          ) : mode === 'items' ? (
            <ItemsSplit
              members={members}
              meId={meId}
              items={items}
              onItems={setItems}
              serviceFee={serviceFee}
              onServiceFee={setServiceFee}
              discount={discount}
              onDiscount={setDiscount}
              result={itemsResult}
              receiptTotal={receiptTotal}
            />
          ) : mode === 'weights' ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">Cada pessoa paga em proporção ao peso. Ex.: o número de dias na casa.</p>
              <ul className="card divide-y divide-line overflow-hidden">
                {members.map((member) => {
                  const weight = weights[member.id] ?? 0
                  const share = weightShares.find((item) => item.memberId === member.id)
                  return (
                    <li key={member.id} className="flex min-h-14 items-center gap-3 px-3 py-1.5">
                      <Avatar name={member.name} src={member.avatar} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{member.name}</span>
                        <span className="block text-xs text-muted">{share && amount > 0 ? formatBRL(share.amount) : '—'}</span>
                      </span>
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          className="icon-btn text-muted hover:bg-ink/6"
                          aria-label={`Diminuir peso de ${member.name}`}
                          onClick={() => setWeight(member.id, weight - 1)}
                        >
                          <Minus size={18} />
                        </button>
                        <input
                          aria-label={`Peso de ${member.name}`}
                          inputMode="numeric"
                          enterKeyHint="next"
                          autoComplete="off"
                          className="field w-14 px-1 text-center"
                          value={weight}
                          onChange={(event) => setWeight(member.id, Number(event.target.value.replace(/\D/g, '').slice(0, 5)))}
                        />
                        <button
                          type="button"
                          className="icon-btn text-muted hover:bg-ink/6"
                          aria-label={`Aumentar peso de ${member.name}`}
                          onClick={() => setWeight(member.id, weight + 1)}
                        >
                          <Plus size={18} />
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <ul className="card divide-y divide-line overflow-hidden">
              {members.map((member) => (
                <li key={member.id} className="flex min-h-14 items-center gap-3 px-3 py-1.5">
                  <Avatar name={member.name} src={member.avatar} size={32} />
                  <span className="min-w-0 flex-1 truncate">{member.name}</span>
                  <div className="w-36 shrink-0">
                    <MoneyInput
                      label={`Parte de ${member.name}`}
                      value={exact[member.id] ?? 0}
                      onChange={(cents) => setExact((current) => ({ ...current, [member.id]: cents }))}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </form>
      </fieldset>
    </Sheet>
  )
}
