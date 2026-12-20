import { CalendarDays, CalendarCheck, ChevronRight, Plus, ShoppingCart, Sparkles } from 'lucide-react'
import { useState } from 'react'
import type { ShoppingEvent, ShoppingItem, ShoppingList, ShoppingPurchase } from '../../shared/contract'
import { eventStats, listStats } from '../../shared/shopping'
import { dayLabel } from '../format'
import { IconBadge } from '../components/IconBadge'
import { ProgressBar, period, progressText, spendingText } from '../components/ShoppingBits'
import { ListSkeleton } from '../components/Skeleton'
import { inGroup, openSheet } from '../router'
import { useShopping } from '../shopping'
import { useApp } from '../store'

type Tab = 'eventos' | 'listas'

const memory: { archived: boolean; tab: Tab | null } = { archived: false, tab: null }

export function ListCard({ list, items, purchases }: { list: ShoppingList; items: ShoppingItem[]; purchases: ShoppingPurchase[] }) {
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
            {list.dueDate ? `Até ${dayLabel(list.dueDate)}` : 'Sem data'}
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


function EventRow({ event, lists, items, purchases }: { event: ShoppingEvent; lists: ShoppingList[]; items: ShoppingItem[]; purchases: ShoppingPurchase[] }) {
  const stats = eventStats(event, lists, items, purchases)
  const when = period(event)
  return (
    <a href={`#${inGroup(`/listas/e/${encodeURIComponent(event.id)}`)}`} className="card block space-y-3 p-4">
      <div className="flex items-center gap-3">
        <IconBadge>
          <CalendarDays size={18} />
        </IconBadge>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{event.name}</p>
          <p className="truncate text-[13px] text-muted">
            {when ? `${when} · ` : ''}
            {stats.lists} {stats.lists === 1 ? 'lista' : 'listas'}
          </p>
        </div>
        {event.archived ? <span className="pill shrink-0 bg-ink/8 text-muted">Arquivado</span> : null}
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
      </div>
      <ProgressBar percent={stats.progress.percent} label={`Progresso de ${event.name}`} />
      <p className="text-[13px] text-muted">{progressText(stats.progress)}</p>
    </a>
  )
}

export function Listas() {
  const { state } = useApp()
  const { data, failed, reload } = useShopping()
  const [archived, setArchivedState] = useState(memory.archived)
  const [tabState, setTabState] = useState<Tab | null>(memory.tab)
  const readOnly = state?.archived === true
  const setArchived = (value: boolean) => {
    memory.archived = value
    setArchivedState(value)
  }
  const setTab = (value: Tab) => {
    memory.tab = value
    setTabState(value)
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
  const eventsOpen = events.filter((event) => !event.archived)
  const eventsDone = events.filter((event) => event.archived)
  const loose = lists.filter((list) => list.eventId === null)
  const looseOpen = loose.filter((list) => !list.archived)
  const looseDone = loose.filter((list) => list.archived)
  const hasTemplate = events.some((event) => event.templateKey === 'reveillon-2027')
  const tab: Tab = tabState ?? (eventsOpen.length > 0 || looseOpen.length === 0 ? 'eventos' : 'listas')
  const itemsOf = (own: ShoppingList[]) => {
    const ids = new Set(own.map((list) => list.id))
    return items.filter((item) => ids.has(item.listId))
  }
  const listCard = (list: ShoppingList) => <ListCard key={list.id} list={list} items={items.filter((item) => item.listId === list.id)} purchases={purchases} />
  const eventRow = (event: ShoppingEvent) => {
    const own = lists.filter((list) => list.eventId === event.id && !list.archived)
    return <EventRow key={event.id} event={event} lists={own} items={itemsOf(own)} purchases={purchases} />
  }
  const doneCount = tab === 'eventos' ? eventsDone.length : looseDone.length

  const tabButton = (value: Tab, label: string, count: number) => (
    <button
      key={value}
      type="button"
      role="tab"
      aria-selected={tab === value}
      className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full text-sm font-semibold ${tab === value ? 'bg-brand text-on-brand' : 'text-muted hover:text-ink'}`}
      onClick={() => setTab(value)}
    >
      {label}
      <span className={`text-xs ${tab === value ? 'opacity-80' : ''}`}>{count}</span>
    </button>
  )

  const addLabel = tab === 'eventos' ? 'Novo evento' : 'Nova lista'
  const addPath = tab === 'eventos' ? '/listas/evento-novo' : '/listas/nova'
  const addCard = readOnly ? null : (
    <button
      type="button"
      className="flex min-h-14 w-full items-center justify-center gap-2 rounded-card border-2 border-dashed border-ink/20 text-[15px] font-semibold text-brand hover:bg-ink/6"
      onClick={() => openSheet(addPath)}
    >
      <Plus size={18} /> {addLabel}
    </button>
  )

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Eventos e listas" className="flex min-w-0 flex-1 gap-1 rounded-full bg-raised p-1">
          {tabButton('eventos', 'Eventos', eventsOpen.length)}
          {tabButton('listas', 'Listas', looseOpen.length)}
        </div>
      </div>

      {tab === 'eventos' ? (
        eventsOpen.length === 0 ? (
          <div className="card space-y-4 p-6 text-center">
            <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-brand/14 text-brand">
              <CalendarCheck size={26} aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <p className="text-lg font-semibold">Nenhum evento ainda</p>
              <p className="text-sm text-muted">Crie um evento para juntar as listas de compras dele, ou comece por um modelo pronto.</p>
            </div>
            {readOnly ? null : (
              <div className="flex flex-col gap-2">
                <button type="button" className="btn-primary" onClick={() => openSheet('/listas/evento-novo')}>
                  <Plus size={18} /> Criar o primeiro evento
                </button>
                {hasTemplate ? null : (
                  <button type="button" className="btn-soft" onClick={() => openSheet('/listas/modelo')}>
                    <Sparkles size={16} /> Criar a partir de modelo
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <section className="space-y-3" aria-label="Eventos">
            {addCard}
            {eventsOpen.map(eventRow)}
          </section>
        )
      ) : looseOpen.length === 0 ? (
        <div className="card space-y-4 p-6 text-center">
          <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-brand/14 text-brand">
            <ShoppingCart size={26} aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <p className="text-lg font-semibold">Nenhuma lista sem evento</p>
            <p className="text-sm text-muted">Listas de um evento ficam dentro dele. Aqui ficam as compras avulsas do grupo.</p>
          </div>
          {readOnly ? null : (
            <button type="button" className="btn-primary" onClick={() => openSheet('/listas/nova')}>
              <Plus size={18} /> Criar a primeira lista
            </button>
          )}
        </div>
      ) : (
        <section className="space-y-3" aria-label="Listas sem evento">
          {addCard}
          {looseOpen.map(listCard)}
        </section>
      )}

      {readOnly || hasTemplate || tab !== 'eventos' || eventsOpen.length === 0 ? null : (
        <button type="button" className="btn-soft w-full" onClick={() => openSheet('/listas/modelo')}>
          <Sparkles size={16} /> Criar a partir de modelo
        </button>
      )}

      {doneCount > 0 ? (
        <section className="space-y-3">
          <button type="button" className="min-h-11 text-sm font-semibold text-muted" aria-expanded={archived} onClick={() => setArchived(!archived)}>
            {archived ? 'Ocultar arquivados' : `Mostrar arquivados (${doneCount})`}
          </button>
          {archived ? <div className="space-y-3">{tab === 'eventos' ? eventsDone.map(eventRow) : looseDone.map(listCard)}</div> : null}
        </section>
      ) : null}
    </div>
  )
}
