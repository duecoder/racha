import { CalendarDays, ChevronRight, MapPin, Plus, ShoppingCart, Sparkles } from 'lucide-react'
import { useState } from 'react'
import type { ShoppingEvent, ShoppingItem, ShoppingList, ShoppingPurchase } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { eventStats, listStats } from '../../shared/shopping'
import { dayLabel } from '../format'
import { IconBadge } from '../components/IconBadge'
import { PhasePill, ProgressBar, UnpricedNote, period, progressText, spendingText } from '../components/ShoppingBits'
import { ListSkeleton } from '../components/Skeleton'
import { inGroup, openSheet } from '../router'
import { useShopping } from '../shopping'
import { useApp } from '../store'

const memory = { filter: 'all', archived: false }

export function EventCard({ event, lists, items, purchases }: { event: ShoppingEvent; lists: ShoppingList[]; items: ShoppingItem[]; purchases: ShoppingPurchase[] }) {
  const stats = eventStats(event, lists, items, purchases)
  const when = period(event)
  return (
    <a href={`#${inGroup(`/listas/e/${encodeURIComponent(event.id)}`)}`} className="card-hero block space-y-4 p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lg leading-snug font-bold">{event.name}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
            {when ? (
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={14} aria-hidden="true" /> {when}
              </span>
            ) : null}
            {event.location ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin size={14} className="shrink-0" aria-hidden="true" /> <span className="truncate">{event.location}</span>
              </span>
            ) : null}
          </div>
        </div>
        <PhasePill event={event} />
      </div>
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-muted">{progressText(stats.progress)}</span>
          <span className="text-2xl font-bold">{stats.progress.percent}%</span>
        </div>
        <ProgressBar percent={stats.progress.percent} label={`Progresso de ${event.name}`} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-control bg-bg/60 p-3">
          <p className="text-xs text-muted">Gasto</p>
          <p className="mt-0.5 font-semibold">{spendingText(stats.spending)}</p>
        </div>
        <div className="rounded-control bg-bg/60 p-3">
          <p className="text-xs text-muted">{stats.budget === null ? 'Orçamento' : stats.remaining !== null && stats.remaining < 0 ? 'Acima do orçamento' : 'Restam'}</p>
          <p className={`mt-0.5 font-semibold ${stats.remaining !== null && stats.remaining < 0 ? 'text-negative' : ''}`}>
            {stats.budget === null || stats.remaining === null ? 'Sem orçamento' : formatBRL(Math.abs(stats.remaining))}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>
          {stats.lists} {stats.lists === 1 ? 'lista' : 'listas'}
        </span>
        <UnpricedNote spending={stats.spending} />
      </div>
    </a>
  )
}

export function ListCard({ list, event, items, purchases }: { list: ShoppingList; event: ShoppingEvent | undefined; items: ShoppingItem[]; purchases: ShoppingPurchase[] }) {
  const stats = listStats(items, purchases)
  return (
    <a href={`#${inGroup(`/listas/l/${encodeURIComponent(list.id)}`)}`} className="card block space-y-3 p-4">
      <div className="flex items-center gap-3">
        <IconBadge>
          <ShoppingCart size={18} />
        </IconBadge>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{list.name}</p>
          <p className="truncate text-[13px] text-muted">
            {event ? event.name : 'Sem evento'}
            {list.dueDate ? ` · até ${dayLabel(list.dueDate)}` : ''}
          </p>
        </div>
        {list.archived ? <span className="pill shrink-0 bg-ink/8 text-muted">Arquivada</span> : null}
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
      </div>
      <ProgressBar percent={stats.progress.percent} label={`Progresso de ${list.name}`} />
      <div className="flex items-center justify-between gap-2 text-[13px] text-muted">
        <span>{progressText(stats.progress)}</span>
        <span>{spendingText(stats.spending)}</span>
      </div>
    </a>
  )
}

export function Listas() {
  const { state } = useApp()
  const { data, failed, reload } = useShopping()
  const [filter, setFilterState] = useState(memory.filter)
  const [archived, setArchivedState] = useState(memory.archived)
  const readOnly = state?.archived === true
  const setFilter = (value: string) => {
    memory.filter = value
    setFilterState(value)
  }
  const setArchived = (value: boolean) => {
    memory.archived = value
    setArchivedState(value)
  }

  if (!data) {
    if (!failed) return <ListSkeleton rows={4} />
    return (
      <div className="card space-y-3 p-6 text-center">
        <p className="text-muted">Não foi possível carregar as listas.</p>
        <button type="button" className="btn-soft" onClick={() => void reload()}>
          Tentar de novo
        </button>
      </div>
    )
  }

  const { events, lists, items, purchases } = data
  const itemsOf = (listIds: Set<string>) => items.filter((item) => listIds.has(item.listId))
  const eventsOpen = events.filter((event) => !event.archived)
  const eventsDone = events.filter((event) => event.archived)
  const activeFilter = filter === 'all' || filter === 'none' || eventsOpen.some((event) => event.id === filter) ? filter : 'all'
  const listsOpen = lists.filter((list) => !list.archived)
  const listsDone = lists.filter((list) => list.archived)
  const visibleLists = listsOpen.filter((list) => (activeFilter === 'all' ? true : activeFilter === 'none' ? list.eventId === null : list.eventId === activeFilter))
  const visibleEvents = activeFilter === 'all' ? eventsOpen : eventsOpen.filter((event) => event.id === activeFilter)
  const eventOf = (id: string | null) => events.find((event) => event.id === id)
  const hasTemplate = events.some((event) => event.templateKey === 'reveillon-2027')
  const empty = events.length === 0 && lists.length === 0

  const eventCard = (event: ShoppingEvent) => {
    const own = lists.filter((list) => list.eventId === event.id && !list.archived)
    return <EventCard key={event.id} event={event} lists={own} items={itemsOf(new Set(own.map((list) => list.id)))} purchases={purchases} />
  }
  const listCard = (list: ShoppingList) => <ListCard key={list.id} list={list} event={eventOf(list.eventId)} items={items.filter((item) => item.listId === list.id)} purchases={purchases} />

  const chip = (value: string, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={activeFilter === value}
      className={`inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold ${activeFilter === value ? 'bg-brand text-on-brand' : 'bg-raised text-ink hover:bg-overlay'}`}
      onClick={() => setFilter(value)}
    >
      {label}
    </button>
  )

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-2xl font-bold">Listas</h2>
        {readOnly ? null : (
          <>
            <button type="button" className="btn-soft" onClick={() => openSheet('/listas/evento-novo')}>
              <CalendarDays size={16} /> Evento
            </button>
            <button type="button" className="btn-soft" onClick={() => openSheet('/listas/nova')}>
              <Plus size={16} /> Lista
            </button>
          </>
        )}
      </div>

      {empty ? (
        <div className="card space-y-4 p-6 text-center">
          <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-brand/14 text-brand">
            <ShoppingCart size={26} aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <p className="text-lg font-semibold">Nenhuma lista por aqui ainda</p>
            <p className="text-sm text-muted">Monte uma lista de compras para o grupo ou crie tudo de uma vez a partir de um modelo.</p>
          </div>
          {readOnly ? null : (
            <div className="flex flex-col gap-2">
              <button type="button" className="btn-primary" onClick={() => openSheet('/listas/modelo')}>
                <Sparkles size={18} /> Criar a partir de modelo
              </button>
              <button type="button" className="btn-soft" onClick={() => openSheet('/listas/nova')}>
                Nova lista
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {eventsOpen.length > 0 ? (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filtrar por evento">
              {chip('all', 'Todas')}
              {eventsOpen.map((event) => chip(event.id, event.name))}
              {chip('none', 'Sem evento')}
            </div>
          ) : null}

          {visibleEvents.length > 0 && activeFilter !== 'none' ? <section className="space-y-3" aria-label="Eventos">{visibleEvents.map(eventCard)}</section> : null}

          <section className="space-y-3" aria-label="Listas">
            {visibleEvents.length > 0 && activeFilter === 'all' ? <h3 className="px-1 text-sm font-semibold text-muted">Todas as listas</h3> : null}
            {visibleLists.length === 0 ? <p className="card p-5 text-center text-sm text-muted">Nenhuma lista nesta seleção.</p> : visibleLists.map(listCard)}
          </section>

          {readOnly || hasTemplate ? null : (
            <button type="button" className="btn-soft w-full" onClick={() => openSheet('/listas/modelo')}>
              <Sparkles size={16} /> Criar a partir de modelo
            </button>
          )}

          {eventsDone.length + listsDone.length > 0 ? (
            <section className="space-y-3">
              <button type="button" className="min-h-11 text-sm font-semibold text-muted" aria-expanded={archived} onClick={() => setArchived(!archived)}>
                {archived ? 'Ocultar arquivados' : `Mostrar arquivados (${eventsDone.length + listsDone.length})`}
              </button>
              {archived ? (
                <div className="space-y-3">
                  {eventsDone.map(eventCard)}
                  {listsDone.map(listCard)}
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
