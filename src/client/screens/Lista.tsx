import { ChevronLeft, LoaderCircle, Plus, Receipt, Search, Settings, ShoppingBasket, UserX } from 'lucide-react'
import { useState } from 'react'
import type { ShoppingItem, ShoppingList, ShoppingPurchase } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { filterItems, formatQuantityUnit, groupByCategory, itemRemaining, itemStatus, listStats, purchasesOf, withItemState, withPurchase, withoutPurchase } from '../../shared/shopping'
import type { ItemFilter, ShoppingStatus } from '../../shared/shopping'
import { Avatar } from '../components/Avatar'
import { Select } from '../components/Select'
import { ProgressBar, StatusMark, StatusPill, UnpricedNote, progressText } from '../components/ShoppingBits'
import { ShoppingListSkeleton } from '../components/Skeleton'
import { api } from '../api'
import { dayLabel } from '../format'
import { inGroup, openSheet } from '../router'
import { buying, useShopping } from '../shopping'
import { useApp } from '../store'
import { useToast } from '../toast'
import { useDraftId } from '../useDraftId'

type Mode = 'open' | 'all' | 'mine' | 'unassigned'

const FILTERS: { id: Mode; label: string }[] = [
  { id: 'open', label: 'Pendentes' },
  { id: 'all', label: 'Todos' },
  { id: 'mine', label: 'Meus' },
  { id: 'unassigned', label: 'Sem responsável' },
]

const memory: { mode: Mode } = { mode: 'open' }

function quantityText(item: ShoppingItem, status: ShoppingStatus, remaining: number | null): string {
  if (item.quantity === null) return 'A definir'
  if (status === 'partial' && remaining !== null) return `faltam ${formatQuantityUnit(remaining, item.unit)}`
  return formatQuantityUnit(item.quantity, item.unit)
}

function Row({ item, list, purchases, readOnly, market }: { item: ShoppingItem; list: ShoppingList; purchases: ShoppingPurchase[]; readOnly: boolean; market: boolean }) {
  const { state } = useApp()
  const { changeItem, savingItems } = useShopping()
  const toast = useToast()
  const draft = useDraftId()
  const own = purchasesOf(item, purchases)
  const status = itemStatus(item, own)
  const remaining = itemRemaining(item, own)
  const members = state?.members ?? []
  const assignees = item.assigneeIds.map((id) => members.find((member) => member.id === id)).filter((member) => member !== undefined)
  const saving = savingItems.has(item.id)
  const done = status === 'purchased' || status === 'already_have' || status === 'cancelled'
  const open = () => openSheet(`/listas/l/${encodeURIComponent(list.id)}/item/${encodeURIComponent(item.id)}`)
  const buy = async (quantity: number | null) => {
    const created = await changeItem({ itemId: item.id, action: () => draft.send((id) => api.createShoppingPurchase(id, item.id, { quantity, total: null })), apply: withPurchase })
    if (created) {
      draft.renew()
      toast.show(`${item.name} marcado como comprado`, {
        actionLabel: 'Informar preço',
        onAction: () => openSheet(`/listas/l/${encodeURIComponent(list.id)}/compra/${encodeURIComponent(item.id)}?c=${encodeURIComponent(created.id)}`),
      })
    }
  }
  const toggle = async () => {
    if (readOnly || saving) return
    if (own.some((purchase) => draft.matches(purchase.id))) draft.renew()
    if (status === 'already_have' || status === 'cancelled') {
      await changeItem({ itemId: item.id, action: () => api.updateShoppingItem(item.id, { state: 'active' }), apply: (current) => withItemState(current, item.id, 'active') })
      return
    }
    if ((status === 'pending' || status === 'partial') && market) {
      openSheet(`/listas/l/${encodeURIComponent(list.id)}/preco/${encodeURIComponent(item.id)}`)
      return
    }
    if (status === 'pending' || status === 'partial') {
      await buy(status === 'partial' ? remaining : item.quantity)
      return
    }
    const mine = own.filter((purchase) => purchase.canEdit).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    if (!mine) {
      toast.show('Só quem registrou a compra pode desfazer.', { tone: 'error' })
      return
    }
    const removed = await changeItem({
      itemId: item.id,
      action: () => api.deleteShoppingPurchase(mine.id).then(() => true),
      apply: (current) => withoutPurchase(current, mine.id),
    })
    if (removed) {
      toast.show(`Compra de ${item.name} desfeita`, {
        actionLabel: 'Desfazer',
        onAction: () =>
          void changeItem({
            itemId: item.id,
            action: () => api.createShoppingPurchase(crypto.randomUUID(), item.id, { quantity: mine.quantity, total: mine.total }),
            apply: withPurchase,
          }),
      })
    }
  }

  return (
    <li className={`flex items-center gap-1 ${market ? 'min-h-[68px]' : 'min-h-14'}`}>
      <button
        type="button"
        className="inline-flex size-12 shrink-0 items-center justify-center rounded-full hover:bg-ink/6 disabled:cursor-not-allowed disabled:opacity-60"
        aria-label={saving ? `Salvando ${item.name}` : status === 'purchased' ? `Desfazer compra de ${item.name}` : status === 'already_have' || status === 'cancelled' ? `Reativar ${item.name}` : `Marcar ${item.name} como comprado`}
        aria-pressed={status === 'purchased'}
        aria-busy={saving}
        disabled={readOnly}
        onClick={() => void toggle()}
      >
        {saving ? <LoaderCircle size={market ? 32 : 28} className="animate-spin text-brand" aria-hidden="true" /> : <StatusMark status={status} size={market ? 32 : 28} />}
      </button>
      <button type="button" className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-control py-1.5 pl-1 text-left" onClick={open}>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] font-medium  ${done ? 'text-muted' : ''} ${status === 'cancelled' ? 'line-through' : ''}`}>
            {item.name}
            {item.optional ? <span className="ml-2 align-middle text-xs font-semibold text-muted">opcional</span> : null}
          </span>
          <span className={`block truncate text-[13px] ${item.quantity === null && !done ? 'text-brand' : 'text-muted'}`}>
            {quantityText(item, status, remaining)}
            {item.notes ? ` · ${item.notes}` : ''}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {status === 'pending' ? null : <StatusPill status={status} />}
          {assignees.length > 0 ? (
            <span className="flex -space-x-2" style={{ ['--avatar-ring' as string]: 'var(--color-surface)' }}>
              {assignees.slice(0, 3).map((member) => (
                <Avatar key={member.id} name={member.name} src={member.avatar} size={22} />
              ))}
            </span>
          ) : status === 'pending' ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <UserX size={12} aria-hidden="true" /> sem responsável
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

export function Lista({ id }: { id: string }) {
  const { state, meId } = useApp()
  const { data, failed, reload } = useShopping()
  const [mode, setModeState] = useState<Mode>(memory.mode)
  const [market, setMarketState] = useState(buying.active)
  const [payerId, setPayerState] = useState(buying.payerId ?? meId ?? '')
  const [query, setQuery] = useState('')
  const setMode = (value: Mode) => {
    memory.mode = value
    setModeState(value)
  }
  const setMarket = (value: boolean) => {
    buying.active = value
    if (value) buying.payerId = payerId || meId
    setMarketState(value)
  }
  const setPayer = (value: string) => {
    buying.payerId = value
    setPayerState(value)
  }

  if (!data) {
    return failed ? (
      <div className="card space-y-3 p-6 text-center">
        <p className="text-muted">Não foi possível carregar a lista.</p>
        <button type="button" className="btn-soft min-h-10 px-4" onClick={() => void reload()}>
          Tentar de novo
        </button>
      </div>
    ) : (
      <ShoppingListSkeleton />
    )
  }

  const list = data.lists.find((candidate) => candidate.id === id)
  const event = list ? data.events.find((candidate) => candidate.id === list.eventId) : undefined
  const backHref = `#${inGroup(event ? `/listas/e/${encodeURIComponent(event.id)}` : '/listas')}`
  const back = (
    <a href={backHref} className="inline-flex min-h-11 min-w-0 items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
      <ChevronLeft size={18} className="shrink-0" /> <span className="truncate">{event ? event.name : 'Listas'}</span>
    </a>
  )
  if (!list) {
    return (
      <div className="space-y-4">
        {back}
        <p className="card p-6 text-center text-muted">Essa lista não existe mais.</p>
      </div>
    )
  }

  const readOnly = state?.archived === true || list.archived || event?.archived === true
  const items = data.items.filter((item) => item.listId === list.id)
  const stats = listStats(items, data.purchases)
  const effective: Mode = market ? 'open' : mode
  const filter: ItemFilter = {
    query,
    status: effective === 'open' ? 'open' : undefined,
    mine: effective === 'mine' ? meId : undefined,
    unassigned: effective === 'unassigned',
  }
  const visible = filterItems(items, data.purchases, filter)
  const groups = groupByCategory(visible, data.purchases)
  const itemPath = `/listas/l/${encodeURIComponent(list.id)}`
  const itemIdsOfList = new Set(items.map((item) => item.id))
  const unbilled = data.purchases.filter((purchase) => itemIdsOfList.has(purchase.itemId) && !purchase.billed)
  const billable = unbilled.reduce((sum, purchase) => sum + (purchase.total ?? 0), 0)
  const trip = unbilled.filter((purchase) => purchase.memberId === payerId)
  const tripTotal = trip.reduce((sum, purchase) => sum + (purchase.total ?? 0), 0)
  const members = state?.members ?? []
  const active = market && !readOnly

  const finish = () => {
    if (billable > 0) openSheet(`${itemPath}/lancar`)
    else setMarket(false)
  }

  return (
    <div className={`space-y-4 ${active ? 'pb-32' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        {back}
        {active ? (
          <button type="button" className="btn-soft min-h-11 shrink-0 px-4" onClick={() => setMarket(false)}>
            Sair do modo compra
          </button>
        ) : state?.archived === true ? null : (
          <button type="button" className="icon-btn shrink-0 bg-raised hover:bg-overlay" aria-label="Configurar lista" onClick={() => openSheet(`${itemPath}/config`)}>
            <Settings size={20} />
          </button>
        )}
      </div>

      <section className="space-y-2 px-1" aria-label="Resumo da lista">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg leading-tight font-bold">{list.name}</h2>
            {list.description ? <p className="mt-0.5 text-[13px] text-muted">{list.description}</p> : null}
            {list.dueDate ? <p className="mt-0.5 text-[13px] text-muted">Até {dayLabel(list.dueDate)}</p> : null}
          </div>
          {list.archived ? <span className="pill shrink-0 bg-ink/8 text-muted">Arquivada</span> : <span className="shrink-0 text-2xl font-bold">{stats.progress.percent}%</span>}
        </div>
        <ProgressBar percent={stats.progress.percent} label={`Progresso de ${list.name}`} />
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
          <span>{progressText(stats.progress)}</span>
          <span>·</span>
          <span className="font-semibold text-ink">{formatBRL(stats.spending.spent)}</span>
          <UnpricedNote spending={stats.spending} />
          {stats.unassigned > 0 ? <span className="pill bg-ink/8 text-muted">{stats.unassigned} sem responsável</span> : null}
        </div>
      </section>

      {active ? (
        <section className="card space-y-2 p-4" aria-label="Modo compra">
          <p className="text-[15px] font-semibold">Comprando agora</p>
          <div>
            <span className="label">Quem está pagando</span>
            <Select id="modo-compra-pagador" label="Quem está pagando" value={payerId} options={members.map((member) => ({ value: member.id, label: member.name }))} onChange={setPayer} />
          </div>
          <p className="text-[13px] text-muted">Toque no item para informar quantidade e preço. Ao terminar, use Finalizar para lançar no Racha.</p>
        </section>
      ) : null}

      <div className="relative">
        <Search size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input type="search" className="field pl-11" placeholder="Buscar item" aria-label="Buscar item" value={query} onChange={(event_) => setQuery(event_.target.value)} />
      </div>

      {active ? null : (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="Filtrar itens">
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={mode === option.id}
              className={`inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold ${mode === option.id ? 'bg-brand text-on-brand' : 'bg-raised hover:bg-overlay'}`}
              onClick={() => setMode(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {readOnly || active ? null : (
        <button type="button" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-brand hover:bg-ink/6" onClick={() => openSheet(`${itemPath}/item`)}>
          <Plus size={16} /> Adicionar item
        </button>
      )}

      {groups.length === 0 ? (
        <p className="card p-6 text-center text-sm text-muted">
          {items.length === 0 ? 'Nenhum item ainda. Adicione o primeiro!' : query !== '' ? 'Nenhum item com esse nome.' : effective === 'open' ? 'Tudo certo por aqui: nada pendente.' : 'Nenhum item nesse filtro.'}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.category.id} className="card p-2 pb-1" aria-label={group.category.label}>
            <div className="flex items-baseline justify-between px-3 pt-2 pb-1">
              <h3 className="text-sm font-semibold text-muted">{group.category.label}</h3>
              <span className="text-xs text-muted">
                {group.progress.done}/{group.progress.total}
              </span>
            </div>
            <ul className="divide-y divide-line/60">
              {group.items.map((item) => (
                <Row key={item.id} item={item} list={list} purchases={data.purchases} readOnly={readOnly} market={active} />
              ))}
            </ul>
          </section>
        ))
      )}

      {readOnly || active ? null : (
        <div className="space-y-2">
          <button type="button" className="btn-primary w-full" onClick={() => setMarket(true)}>
            <ShoppingBasket size={18} /> Modo compra
          </button>
          {billable > 0 ? (
            <button type="button" className="btn-soft w-full" onClick={() => openSheet(`${itemPath}/lancar`)}>
              <Receipt size={18} /> Adicionar ao Racha · {formatBRL(billable)}
            </button>
          ) : null}
        </div>
      )}

      {active ? (
        <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+104px)] z-10 px-4 lg:bottom-4 lg:left-64">
          <div className="mx-auto flex max-w-[640px] items-center justify-between gap-3 rounded-full bg-raised py-2 pr-2 pl-5 ring-1 ring-white/10 shadow-lg">
            <div className="min-w-0">
              <p className="text-lg leading-tight font-bold">{formatBRL(tripTotal)}</p>
              <p className="text-xs text-muted">
                {trip.length} {trip.length === 1 ? 'compra' : 'compras'} desta ida
              </p>
            </div>
            <button type="button" className="btn-primary min-h-11 px-6" onClick={finish}>
              Finalizar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
