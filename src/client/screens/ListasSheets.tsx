import { Check, LoaderCircle, Minus, Plus, Sparkles, UserCheck } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { LIMITS } from '../../shared/contract'
import type { ShoppingItem, ShoppingList, ShoppingItemInput } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { SHOPPING_CATEGORIES, SHOPPING_UNITS, formatQuantity, formatQuantityUnit, itemRemaining, itemStatus, parseQuantity, purchasesOf, quantityToInput, unitOf, withPurchase } from '../../shared/shopping'
import type { ShoppingCategoryId, ShoppingUnit } from '../../shared/shopping'
import { findTemplate } from '../../shared/shoppingTemplates'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { DatePicker } from '../components/DatePicker'
import { MoneyInput } from '../components/MoneyInput'
import { Select } from '../components/Select'
import { Sheet, useSheetClose } from '../components/Sheet'
import { ConfirmAction, OptionalDate } from '../components/ShoppingForm'
import { StatusPill, period } from '../components/ShoppingBits'
import { todayIso } from '../format'
import { inGroup, openSheet, replaceRoute } from '../router'
import { buying, useShopping } from '../shopping'
import { useApp } from '../store'
import { useToast } from '../toast'
import { useDraftId } from '../useDraftId'

type SheetProps = { fallback: string }

function Spinner() {
  return <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
}

function Missing({ title, fallback }: { title: string; fallback: string }) {
  const { closing, close, onClosed } = useSheetClose(fallback)
  return (
    <Sheet title={title} onClose={close} closing={closing} onClosed={onClosed}>
      <p className="py-6 text-center text-muted">Não encontramos isso. Pode ter sido removido.</p>
    </Sheet>
  )
}

function ListaSheetForm({ listId, eventId, fallback }: SheetProps & { listId: string | null; eventId: string | null }) {
  const { data, mutate } = useShopping()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const existing = listId ? data?.lists.find((list) => list.id === listId) : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [event, setEvent] = useState(existing ? (existing.eventId ?? '') : (eventId ?? ''))
  const [due, setDue] = useState(existing?.dueDate ?? '')
  const [busy, setBusy] = useState(false)
  const canManage = data?.canManage === true

  if (listId && !existing) return <Missing title="Configurar lista" fallback={fallback} />

  const events = (data?.events ?? []).filter((candidate) => !candidate.archived || candidate.id === existing?.eventId)
  const options = [{ value: '', label: 'Sem evento' }, ...events.map((candidate) => ({ value: candidate.id, label: candidate.name }))]
  const valid = name.trim().length > 0

  const run = async (action: () => Promise<unknown>, after?: () => void) => {
    if (busy) return
    setBusy(true)
    const result = await mutate(async () => {
      await action()
      return true
    })
    setBusy(false)
    if (result) (after ?? close)()
  }

  const submit = (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (!valid) return
    const input = { name: name.trim(), description: description.trim() || null, eventId: event || null, dueDate: due || null }
    void run(() => (existing ? api.updateShoppingList(existing.id, input) : api.createShoppingList(input)))
  }

  const footer = (
    <button type="submit" form="lista-form" className="btn-primary w-full" disabled={busy || !valid || existing?.archived === true}>
      {busy ? 'Salvando...' : existing ? 'Salvar' : 'Criar lista'}
    </button>
  )

  return (
    <Sheet title={existing ? 'Configurar lista' : 'Nova lista'} onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <form id="lista-form" onSubmit={submit}>
        <fieldset disabled={existing?.archived === true} className="m-0 min-w-0 space-y-4 border-0 p-0">
        <div>
          <label htmlFor="lista-name" className="label">
            Nome
          </label>
          <input id="lista-name" className="field" value={name} maxLength={LIMITS.nameMax} placeholder="Ex.: Compra do mercado" onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="lista-desc" className="label">
            Descrição (opcional)
          </label>
          <input id="lista-desc" className="field" value={description} maxLength={LIMITS.descriptionMax} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div>
          <span className="label">Evento</span>
          <Select id="lista-event" label="Evento" value={event} options={options} onChange={setEvent} />
        </div>
        <OptionalDate id="lista-due" label="Prazo" value={due} onChange={setDue} />
        </fieldset>
      </form>
      {existing ? (
        <div className="mt-6 space-y-2 border-t border-line pt-4">
          <button type="button" className="btn-soft w-full" disabled={busy} onClick={() => void run(async () => api.duplicateShoppingList(existing.id), () => close())}>
            Duplicar lista (itens zerados)
          </button>
          {canManage ? (
            <>
              <button type="button" className="btn-ghost w-full" disabled={busy} onClick={() => void run(() => api.archiveShoppingList(existing.id, !existing.archived))}>
                {existing.archived ? 'Desarquivar lista' : 'Arquivar lista'}
              </button>
              <ConfirmAction label="Excluir lista" confirmLabel="Excluir de vez" disabled={busy} onConfirm={() => void run(() => api.deleteShoppingList(existing.id), () => replaceRoute(inGroup('/listas')))} />
            </>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  )
}

function EventoSheetForm({ eventId, fallback }: SheetProps & { eventId: string | null }) {
  const { data, mutate } = useShopping()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const existing = eventId ? data?.events.find((event) => event.id === eventId) : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [location, setLocation] = useState(existing?.location ?? '')
  const [start, setStart] = useState(existing?.startDate ?? '')
  const [end, setEnd] = useState(existing?.endDate ?? '')
  const [budget, setBudget] = useState(existing?.budget ?? 0)
  const [busy, setBusy] = useState(false)
  const canManage = data?.canManage === true

  if (eventId && !existing) return <Missing title="Configurar evento" fallback={fallback} />

  const valid = name.trim().length > 0 && (start === '' || end === '' || end >= start)

  const run = async (action: () => Promise<unknown>, after?: () => void) => {
    if (busy) return
    setBusy(true)
    const result = await mutate(async () => {
      await action()
      return true
    })
    setBusy(false)
    if (result) (after ?? close)()
  }

  const submit = (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (!valid) return
    const input = { name: name.trim(), location: location.trim() || null, startDate: start || null, endDate: end || null, budget: budget > 0 ? budget : null }
    void run(() => (existing ? api.updateShoppingEvent(existing.id, input) : api.createShoppingEvent(input)))
  }

  const footer = (
    <button type="submit" form="evento-form" className="btn-primary w-full" disabled={busy || !valid || existing?.archived === true}>
      {busy ? 'Salvando...' : existing ? 'Salvar' : 'Criar evento'}
    </button>
  )

  return (
    <Sheet title={existing ? 'Configurar evento' : 'Novo evento'} onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <form id="evento-form" onSubmit={submit}>
        <fieldset disabled={existing?.archived === true} className="m-0 min-w-0 space-y-4 border-0 p-0">
        <div>
          <label htmlFor="evento-name" className="label">
            Nome
          </label>
          <input id="evento-name" className="field" value={name} maxLength={LIMITS.nameMax} placeholder="Ex.: Fim de semana na praia" onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="evento-local" className="label">
            Local (opcional)
          </label>
          <input id="evento-local" className="field" value={location} maxLength={LIMITS.nameMax} onChange={(e) => setLocation(e.target.value)} />
        </div>
        <OptionalDate id="evento-start" label="Início" value={start} onChange={setStart} />
        <OptionalDate id="evento-end" label="Fim" value={end} onChange={setEnd} />
        {start !== '' && end !== '' && end < start ? <p className="text-sm text-negative">O fim não pode ser antes do início.</p> : null}
        <div>
          <label htmlFor="evento-budget" className="label">
            Orçamento (opcional)
          </label>
          <MoneyInput id="evento-budget" label="Orçamento" value={budget} onChange={setBudget} />
          <p className="mt-1 px-1 text-xs text-muted">Deixe R$ 0,00 para não usar orçamento.</p>
        </div>
        </fieldset>
      </form>
      {existing && canManage ? (
        <div className="mt-6 space-y-2 border-t border-line pt-4">
          <button type="button" className="btn-ghost w-full" disabled={busy} onClick={() => void run(() => api.archiveShoppingEvent(existing.id, !existing.archived))}>
            {existing.archived ? 'Desarquivar evento' : 'Arquivar evento'}
          </button>
          <ConfirmAction label="Excluir evento" confirmLabel="Excluir de vez" note="As listas do evento ficam, mas sem evento." disabled={busy} onConfirm={() => void run(() => api.deleteShoppingEvent(existing.id), () => replaceRoute(inGroup('/listas')))} />
        </div>
      ) : null}
    </Sheet>
  )
}

function ItemSheetForm({ listId, itemId, fallback }: SheetProps & { listId: string; itemId: string | null }) {
  const { data, mutate } = useShopping()
  const { state, meId } = useApp()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const existing: ShoppingItem | undefined = itemId ? data?.items.find((item) => item.id === itemId) : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [category, setCategory] = useState<ShoppingCategoryId>(existing?.category ?? 'mercearia')
  const [quantity, setQuantity] = useState(existing ? quantityToInput(existing.quantity) : '1')
  const [unit, setUnit] = useState<ShoppingUnit>(existing?.unit ?? 'un')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [optional, setOptional] = useState(existing?.optional ?? false)
  const [target, setTarget] = useState(existing?.listId ?? listId)
  const [owner, setOwner] = useState<'none' | 'me'>('none')
  const [pending, setPending] = useState<string | null>(null)
  const busy = pending !== null

  if (itemId && !existing) return <Missing title="Item" fallback={fallback} />

  const parsed = parseQuantity(quantity)
  const valid = name.trim().length > 0 && parsed.valid
  const members = state?.members ?? []
  const own = existing && data ? purchasesOf(existing, data.purchases) : []
  const status = existing ? itemStatus(existing, own) : 'pending'
  const remaining = existing ? itemRemaining(existing, own) : null
  const mine = existing !== undefined && meId !== null && existing.assigneeIds.includes(meId)
  const closedEvents = new Set((data?.events ?? []).filter((event) => event.archived).map((event) => event.id))
  const isClosed = (list: ShoppingList) => list.archived || (list.eventId !== null && list.eventId !== undefined && closedEvents.has(list.eventId))
  const lists = (data?.lists ?? []).filter((list) => !isClosed(list) || list.id === existing?.listId)
  const itemPath = `/listas/l/${encodeURIComponent(existing?.listId ?? listId)}`

  const run = async (key: string, action: () => Promise<unknown>, after?: () => void) => {
    if (busy) return
    setPending(key)
    const result = await mutate(async () => {
      await action()
      return true
    })
    setPending(null)
    if (result && after) after()
  }

  const input = (): ShoppingItemInput => ({ name: name.trim(), category, quantity: parsed.value, unit, notes: notes.trim() || null, optional })

  const submit = (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (!valid) return
    if (existing) void run('save', () => api.updateShoppingItem(existing.id, { ...input(), ...(target !== existing.listId ? { listId: target } : {}) }), close)
    else {
      void run('save', async () => {
        const created = await api.createShoppingItem(listId, input())
        if (owner === 'me') await api.assumeShoppingItem(created.id)
      }, close)
    }
  }

  const footer = (
    <button type="submit" form="item-form" className="btn-primary w-full" disabled={busy || !valid}>
      {pending === 'save' ? 'Salvando...' : existing ? 'Salvar' : 'Adicionar item'}
    </button>
  )

  return (
    <Sheet title={existing ? 'Item' : 'Novo item'} onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      {existing ? (
        <div className="mb-4 flex items-center justify-between gap-2">
          <StatusPill status={status} />
          {status === 'partial' && remaining !== null ? <span className="text-sm text-muted">faltam {formatQuantityUnit(remaining, existing.unit)}</span> : null}
        </div>
      ) : null}
      <form id="item-form" onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="item-name" className="label">
            Nome
          </label>
          <input id="item-name" className="field" value={name} maxLength={LIMITS.itemNameMax} placeholder="Ex.: Arroz" onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <span className="label">Categoria</span>
          <Select id="item-category" label="Categoria" value={category} options={SHOPPING_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} onChange={(value) => setCategory(value as ShoppingCategoryId)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="item-qty" className="label">
              Quantidade
            </label>
            <input id="item-qty" className="field" inputMode="decimal" value={quantity} placeholder="A definir" aria-invalid={!parsed.valid} onChange={(e) => setQuantity(e.target.value)} />
          </div>
          <div>
            <span className="label">Unidade</span>
            <Select id="item-unit" label="Unidade" value={unit} options={SHOPPING_UNITS.map((u) => ({ value: u.id, label: u.many }))} onChange={(value) => setUnit(value as ShoppingUnit)} />
          </div>
        </div>
        {parsed.valid ? (
          <p className="-mt-2 px-1 text-xs text-muted">{parsed.value === null ? 'Sem quantidade: aparece como "A definir".' : `Fica ${formatQuantityUnit(parsed.value, unit)}.`}</p>
        ) : (
          <p className="-mt-2 px-1 text-xs text-negative">Use um número, como 2 ou 1,5 (até 3 casas).</p>
        )}
        <div>
          <label htmlFor="item-notes" className="label">
            Observação (opcional)
          </label>
          <input id="item-notes" className="field" value={notes} maxLength={LIMITS.shoppingNotesMax} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <label className="flex min-h-12 items-center gap-3 rounded-control bg-raised px-4">
          <input type="checkbox" className="size-5 accent-brand" checked={optional} onChange={(e) => setOptional(e.target.checked)} />
          <span className="text-[15px]">Item opcional</span>
        </label>
        {!existing && meId !== null ? (
          <div>
            <span className="label">Responsável (opcional)</span>
            <Select
              id="item-owner"
              label="Responsável"
              value={owner}
              options={[
                { value: 'none', label: 'Ninguém por enquanto' },
                { value: 'me', label: 'Eu' },
              ]}
              onChange={(value) => setOwner(value === 'me' ? 'me' : 'none')}
            />
          </div>
        ) : null}
        {existing && lists.length > 1 ? (
          <div>
            <span className="label">Lista</span>
            <Select id="item-list" label="Lista" value={target} options={lists.map((list) => ({ value: list.id, label: list.name }))} onChange={setTarget} />
          </div>
        ) : null}
      </form>

      {existing ? (
        <div className="mt-6 space-y-4 border-t border-line pt-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-soft min-h-10 px-4" disabled={busy || meId === null} onClick={() => void run('assignee', () => (mine ? api.leaveShoppingItem(existing.id) : api.assumeShoppingItem(existing.id)))}>
              {pending === 'assignee' ? <Spinner /> : mine ? <Minus size={16} /> : <UserCheck size={16} />} {mine ? 'Largar item' : 'Assumir item'}
            </button>
            {existing.state === 'active' ? (
              <>
                <button type="button" className="btn-soft min-h-10 px-4" disabled={busy} onClick={() => void run('already_have', () => api.updateShoppingItem(existing.id, { state: 'already_have' }), close)}>
                  {pending === 'already_have' ? <Spinner /> : null} Já temos
                </button>
                <button type="button" className="btn-soft min-h-10 px-4" disabled={busy} onClick={() => void run('cancelled', () => api.updateShoppingItem(existing.id, { state: 'cancelled' }), close)}>
                  {pending === 'cancelled' ? <Spinner /> : null} Cancelar item
                </button>
              </>
            ) : (
              <button type="button" className="btn-soft min-h-10 px-4" disabled={busy} onClick={() => void run('active', () => api.updateShoppingItem(existing.id, { state: 'active' }), close)}>
                {pending === 'active' ? <Spinner /> : null} Reativar
              </button>
            )}
          </div>
          {existing.assigneeIds.length > 0 ? (
            <p className="text-sm text-muted">
              Responsável: {existing.assigneeIds.map((id) => members.find((member) => member.id === id)?.name ?? '—').join(', ')}
            </p>
          ) : (
            <p className="text-sm text-muted">Ninguém assumiu esse item ainda.</p>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Compras</h3>
              {existing.state === 'active' ? (
                <button type="button" className="btn-soft min-h-10 px-4" onClick={() => openSheet(`${itemPath}/compra/${encodeURIComponent(existing.id)}`)}>
                  <Plus size={16} /> Registrar compra
                </button>
              ) : null}
            </div>
            {own.length === 0 ? <p className="text-sm text-muted">Nenhuma compra registrada.</p> : null}
            <ul className="space-y-2">
              {own.map((purchase) => (
                <li key={purchase.id} className="flex items-center gap-2 rounded-control bg-raised px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {purchase.quantity === null ? 'Sem quantidade' : formatQuantityUnit(purchase.quantity, existing.unit)} · {purchase.total === null ? 'sem preço' : formatBRL(purchase.total)}
                    </p>
                    <p className="truncate text-xs text-muted">{members.find((member) => member.id === purchase.memberId)?.name ?? 'Alguém'}</p>
                  </div>
                  {purchase.billed ? <span className="pill bg-ink/8 text-muted">No Racha</span> : purchase.canEdit ? (
                    <>
                      <button type="button" className="min-h-11 px-2 text-sm font-semibold text-brand" onClick={() => openSheet(`${itemPath}/compra/${encodeURIComponent(existing.id)}?c=${encodeURIComponent(purchase.id)}`)}>
                        Editar
                      </button>
                      <button type="button" className="min-h-11 px-2 text-sm font-semibold text-negative" disabled={busy} onClick={() => void run(purchase.id, () => api.deleteShoppingPurchase(purchase.id))}>
                        {pending === purchase.id ? 'Removendo...' : 'Remover'}
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>

          <ConfirmAction label="Excluir item" confirmLabel={pending === 'delete' ? 'Excluindo...' : 'Excluir de vez'} disabled={busy} onConfirm={() => void run('delete', () => api.deleteShoppingItem(existing.id), close)} />
        </div>
      ) : null}
    </Sheet>
  )
}

function CompraSheetForm({ itemId, purchaseId, fallback }: SheetProps & { itemId: string; purchaseId: string | null }) {
  const { data, mutate } = useShopping()
  const { state, meId } = useApp()
  const draft = useDraftId()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const item = data?.items.find((candidate) => candidate.id === itemId)
  const purchase = purchaseId ? data?.purchases.find((candidate) => candidate.id === purchaseId) : undefined
  const own = item && data ? purchasesOf(item, data.purchases) : []
  const remaining = item ? itemRemaining(item, own) : null
  const [who, setWho] = useState(purchase?.memberId ?? meId ?? state?.members[0]?.id ?? '')
  const [quantity, setQuantity] = useState(purchase ? quantityToInput(purchase.quantity) : remaining !== null && remaining > 0 ? formatQuantity(remaining) : item?.quantity !== null && item ? quantityToInput(item.quantity) : '')
  const [total, setTotal] = useState(purchase?.total ?? 0)
  const [busy, setBusy] = useState(false)

  if (!item || (purchaseId && !purchase)) return <Missing title="Registrar compra" fallback={fallback} />

  const parsed = parseQuantity(quantity)
  const members = state?.members ?? []
  const unit = unitOf(item.unit)

  const submit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault()
    if (busy || !parsed.valid) return
    setBusy(true)
    const input = { quantity: parsed.value, total: total > 0 ? total : null, memberId: who || undefined }
    const result = await mutate(async () => {
      if (purchase) await api.updateShoppingPurchase(purchase.id, input)
      else await draft.send((id) => api.createShoppingPurchase(id, item.id, input))
      return true
    })
    setBusy(false)
    if (result) close()
  }

  const footer = (
    <button type="submit" form="compra-form" className="btn-primary w-full" disabled={busy || !parsed.valid}>
      {busy ? 'Salvando...' : purchase ? 'Salvar compra' : 'Registrar compra'}
    </button>
  )

  return (
    <Sheet title={purchase ? 'Editar compra' : 'Registrar compra'} onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <form id="compra-form" onSubmit={(e) => void submit(e)} className="space-y-4">
        <div>
          <p className="text-base font-semibold">{item.name}</p>
          <p className="text-sm text-muted">Pedido: {formatQuantityUnit(item.quantity, item.unit)}</p>
        </div>
        <div>
          <span className="label">Quem comprou</span>
          <Select id="compra-who" label="Quem comprou" value={who} options={members.map((member) => ({ value: member.id, label: member.name }))} onChange={setWho} />
        </div>
        <div>
          <label htmlFor="compra-qty" className="label">
            Quantidade comprada ({unit.many})
          </label>
          <input id="compra-qty" className="field" inputMode="decimal" value={quantity} placeholder="Opcional" aria-invalid={!parsed.valid} onChange={(e) => setQuantity(e.target.value)} />
          {parsed.valid ? null : <p className="mt-1 px-1 text-xs text-negative">Use um número, como 2 ou 1,5 (até 3 casas).</p>}
        </div>
        <div>
          <label htmlFor="compra-total" className="label">
            Valor pago (opcional)
          </label>
          <MoneyInput id="compra-total" label="Valor pago" value={total} onChange={setTotal} />
          <p className="mt-1 px-1 text-xs text-muted">Deixe R$ 0,00 para marcar como comprado e informar o preço depois.</p>
        </div>
      </form>
    </Sheet>
  )
}

function ModeloForm({ fallback }: SheetProps) {
  const { data, mutate } = useShopping()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const toast = useToast()
  const template = findTemplate('reveillon-2027')
  const [busy, setBusy] = useState(false)
  if (!template) return <Missing title="Modelos" fallback={fallback} />
  const existing = data?.events.find((event) => event.templateKey === template.key)
  const itemCount = template.lists.reduce((sum, list) => sum + list.items.length, 0)

  const open = (id: string) => replaceRoute(inGroup(`/listas/e/${encodeURIComponent(id)}`))

  const create = async () => {
    if (busy) return
    setBusy(true)
    const result = await mutate(() => api.applyShoppingTemplate(template.key))
    setBusy(false)
    if (result) {
      toast.show('Evento criado a partir do modelo')
      open(result.eventId)
    }
  }

  return (
    <Sheet title="Criar a partir de modelo" onClose={close} closing={closing} onClosed={onClosed}>
      <div className="card-hero space-y-3 p-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-brand/14 text-brand">
            <Sparkles size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-lg font-bold">{template.title}</p>
            <p className="text-sm text-muted">{period(template.event)}</p>
          </div>
        </div>
        <ul className="space-y-1 text-sm text-muted">
          {template.lists.map((list) => (
            <li key={list.key}>
              {list.name} · {list.items.length} itens
            </li>
          ))}
        </ul>
        <p className="text-sm">
          {template.lists.length} listas · {itemCount} itens, já com quantidades e categorias. Depois é só ajustar.
        </p>
        {existing ? (
          <button type="button" className="btn-primary w-full" onClick={() => open(existing.id)}>
            Abrir evento
          </button>
        ) : (
          <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void create()}>
            {busy ? 'Criando...' : 'Criar evento e listas'}
          </button>
        )}
        {existing ? <p className="text-xs text-muted">Esse modelo já foi usado neste grupo.</p> : null}
      </div>
    </Sheet>
  )
}

function Loading({ fallback }: SheetProps) {
  const { closing, close, onClosed } = useSheetClose(fallback)
  return (
    <Sheet title="Carregando" onClose={close} closing={closing} onClosed={onClosed}>
      <div className="space-y-3 py-2" aria-busy="true">
        <div className="skeleton h-12 rounded-control" />
        <div className="skeleton h-12 rounded-control" />
        <div className="skeleton h-12 rounded-control" />
      </div>
    </Sheet>
  )
}

function LancarForm({ listId, fallback }: SheetProps & { listId: string }) {
  const { data } = useShopping()
  const { state, mutate } = useApp()
  const toast = useToast()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const members = state?.members ?? []
  const [picked, setPicked] = useState<string[]>(members.map((member) => member.id))
  const [date, setDate] = useState(todayIso())
  const [busy, setBusy] = useState(false)
  const list = data?.lists.find((candidate) => candidate.id === listId)
  if (!list || !data) return <Missing title="Adicionar ao Racha" fallback={fallback} />

  const itemIds = new Set(data.items.filter((item) => item.listId === list.id).map((item) => item.id))
  const open = data.purchases.filter((purchase) => itemIds.has(purchase.itemId) && !purchase.billed && (purchase.total ?? 0) > 0)
  const byMember = new Map<string, number>()
  for (const purchase of open) byMember.set(purchase.memberId, (byMember.get(purchase.memberId) ?? 0) + (purchase.total ?? 0))
  const total = [...byMember.values()].reduce((sum, value) => sum + value, 0)
  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]))

  const submit = async () => {
    if (busy || picked.length === 0 || open.length === 0) return
    setBusy(true)
    const result = await mutate(() => api.billShoppingList(list.id, { memberIds: picked, date }))
    setBusy(false)
    if (!result) return
    toast.show(result.entries === 1 ? 'Despesa lançada no Racha' : `${result.entries} despesas lançadas no Racha`)
    close()
  }

  const footer = (
    <button type="button" className="btn-primary w-full" disabled={busy || picked.length === 0 || open.length === 0} onClick={() => void submit()}>
      {busy ? 'Lançando...' : `Lançar ${formatBRL(total)}`}
    </button>
  )

  return (
    <Sheet title="Adicionar ao Racha" onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <div className="space-y-5">
        <p className="text-sm text-muted">As compras com preço desta lista viram uma despesa por pessoa que pagou, divididas igualmente entre quem você marcar.</p>
        {open.length === 0 ? (
          <p className="rounded-control bg-raised p-4 text-center text-muted">Não há compras com preço para lançar.</p>
        ) : (
          <ul className="space-y-2">
            {[...byMember.entries()].map(([memberId, value]) => {
              const member = members.find((candidate) => candidate.id === memberId)
              return (
                <li key={memberId} className="flex items-center gap-3 rounded-control bg-raised px-3 py-2">
                  <Avatar name={member?.name ?? '?'} src={member?.avatar} size={28} />
                  <span className="min-w-0 flex-1 truncate font-medium">{member?.name ?? 'Alguém'} pagou</span>
                  <span className="font-semibold">{formatBRL(value)}</span>
                </li>
              )
            })}
          </ul>
        )}
        <div>
          <span className="label">Dividir entre</span>
          <div className="flex flex-wrap gap-2">
            {members.map((member) => {
              const active = picked.includes(member.id)
              return (
                <button
                  key={member.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggle(member.id)}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full pr-4 pl-1.5 text-sm font-medium ${active ? 'bg-brand text-on-brand' : 'bg-raised text-muted'}`}
                >
                  <Avatar name={member.name} src={member.avatar} size={30} />
                  {member.name.split(' ')[0]}
                  {active ? <Check size={14} strokeWidth={3} /> : null}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <label htmlFor="lancar-date" className="label">
            Data
          </label>
          <DatePicker id="lancar-date" label="Data da despesa" value={date} onChange={setDate} />
        </div>
      </div>
    </Sheet>
  )
}

function PrecoForm({ itemId, fallback }: SheetProps & { itemId: string }) {
  const { data, changeItem } = useShopping()
  const { state, meId } = useApp()
  const draft = useDraftId()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const item = data?.items.find((candidate) => candidate.id === itemId)
  const own = item && data ? purchasesOf(item, data.purchases) : []
  const remaining = item ? itemRemaining(item, own) : null
  const payerId = buying.payerId ?? meId ?? state?.members[0]?.id ?? ''
  const [quantity, setQuantity] = useState(remaining !== null && remaining > 0 ? formatQuantity(remaining) : item?.quantity !== null && item ? quantityToInput(item.quantity) : '')
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  if (!item) return <Missing title="Registrar compra" fallback={fallback} />

  const parsed = parseQuantity(quantity)
  const payer = state?.members.find((member) => member.id === payerId)

  const save = async (price: number | null) => {
    if (busy || !parsed.valid) return
    setBusy(true)
    const result = await changeItem({
      itemId: item.id,
      action: () => draft.send((id) => api.createShoppingPurchase(id, item.id, { quantity: parsed.value, total: price, memberId: payerId || undefined })),
      apply: withPurchase,
    })
    setBusy(false)
    if (result) close()
  }

  const footer = (
    <div className="flex gap-2">
      <button type="button" className="btn-soft flex-1" disabled={busy || !parsed.valid} onClick={() => void save(null)}>
        Sem preço
      </button>
      <button type="button" className="btn-primary flex-[2]" disabled={busy || !parsed.valid || total <= 0} onClick={() => void save(total)}>
        {busy ? 'Salvando...' : 'Confirmar'}
      </button>
    </div>
  )

  return (
    <Sheet title="Registrar compra" onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <div className="space-y-4">
        <div>
          <p className="text-base font-semibold">{item.name}</p>
          <p className="text-[13px] text-muted">
            Pedido: {formatQuantityUnit(item.quantity, item.unit)}
            {payer ? ` · pago por ${payer.name.split(' ')[0]}` : ''}
          </p>
        </div>
        <div>
          <label htmlFor="preco-total" className="label">
            Valor pago
          </label>
          <MoneyInput id="preco-total" label="Valor pago" value={total} onChange={setTotal} />
        </div>
        <div>
          <label htmlFor="preco-qty" className="label">
            Quantidade comprada ({unitOf(item.unit).many})
          </label>
          <input id="preco-qty" className="field" inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </div>
      </div>
    </Sheet>
  )
}

function useReady(): boolean {
  return useShopping().data !== null
}

export function ListaSheet(props: Parameters<typeof ListaSheetForm>[0]) {
  return useReady() ? <ListaSheetForm {...props} /> : <Loading fallback={props.fallback} />
}

export function EventoSheet(props: Parameters<typeof EventoSheetForm>[0]) {
  return useReady() ? <EventoSheetForm {...props} /> : <Loading fallback={props.fallback} />
}

export function ItemSheet(props: Parameters<typeof ItemSheetForm>[0]) {
  return useReady() ? <ItemSheetForm {...props} /> : <Loading fallback={props.fallback} />
}

export function CompraSheet(props: Parameters<typeof CompraSheetForm>[0]) {
  return useReady() ? <CompraSheetForm {...props} /> : <Loading fallback={props.fallback} />
}

export function ModeloSheet(props: Parameters<typeof ModeloForm>[0]) {
  return useReady() ? <ModeloForm {...props} /> : <Loading fallback={props.fallback} />
}

export function LancarSheet(props: Parameters<typeof LancarForm>[0]) {
  return useReady() ? <LancarForm {...props} /> : <Loading fallback={props.fallback} />
}

export function PrecoSheet(props: Parameters<typeof PrecoForm>[0]) {
  return useReady() ? <PrecoForm {...props} /> : <Loading fallback={props.fallback} />
}
