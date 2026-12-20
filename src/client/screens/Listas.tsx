import { ChevronRight, Plus, Settings, ShoppingCart, Sparkles } from 'lucide-react'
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

const memory = { archived: false }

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


function EventHeader({ event, lists, items, purchases, readOnly }: { event: ShoppingEvent; lists: ShoppingList[]; items: ShoppingItem[]; purchases: ShoppingPurchase[]; readOnly: boolean }) {
  const stats = eventStats(event, lists, items, purchases)
  const when = period(event)
  const base = `/listas/e/${encodeURIComponent(event.id)}`
  return (
    <div className="space-y-2 px-1">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold">{event.name}</h3>
          <p className="truncate text-[13px] text-muted">
            {when ? `${when} · ` : ''}
            {stats.progress.percent}%
          </p>
        </div>
        {readOnly ? null : (
          <>
            <button type="button" className="icon-btn bg-raised hover:bg-overlay" aria-label={`Nova lista em ${event.name}`} onClick={() => openSheet(`${base}/nova`)}>
              <Plus size={18} />
            </button>
            <button type="button" className="icon-btn bg-raised hover:bg-overlay" aria-label={`Configurar ${event.name}`} onClick={() => openSheet(`${base}/config`)}>
              <Settings size={18} />
            </button>
          </>
        )}
      </div>
      <ProgressBar percent={stats.progress.percent} label={`Progresso de ${event.name}`} />
    </div>
  )
}

export function Listas() {
  const { state } = useApp()
  const { data, failed, reload } = useShopping()
  const [archived, setArchivedState] = useState(memory.archived)
  const readOnly = state?.archived === true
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
  const eventsOpen = events.filter((event) => !event.archived)
  const eventsDone = events.filter((event) => event.archived)
  const listsOpen = lists.filter((list) => !list.archived)
  const listsDone = lists.filter((list) => list.archived)
  const hasTemplate = events.some((event) => event.templateKey === 'reveillon-2027')
  const empty = events.length === 0 && lists.length === 0
  const itemsOf = (own: ShoppingList[]) => {
    const ids = new Set(own.map((list) => list.id))
    return items.filter((item) => ids.has(item.listId))
  }
  const listCard = (list: ShoppingList) => <ListCard key={list.id} list={list} items={items.filter((item) => item.listId === list.id)} purchases={purchases} />
  const looseLists = listsOpen.filter((list) => list.eventId === null || !eventsOpen.some((event) => event.id === list.eventId))

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-2xl font-bold">Listas</h2>
        {readOnly ? null : (
          <>
            <button type="button" className="btn-soft" onClick={() => openSheet('/listas/evento-novo')}>
              <Plus size={16} /> Evento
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
          {eventsOpen.map((event) => {
            const own = listsOpen.filter((list) => list.eventId === event.id)
            return (
              <section key={event.id} className="space-y-3" aria-label={event.name}>
                <EventHeader event={event} lists={own} items={itemsOf(own)} purchases={purchases} readOnly={readOnly} />
                {own.length === 0 ? <p className="card p-4 text-center text-[13px] text-muted">Este evento ainda não tem listas.</p> : own.map(listCard)}
              </section>
            )
          })}

          {looseLists.length > 0 ? (
            <section className="space-y-3" aria-label="Listas sem evento">
              {eventsOpen.length > 0 ? <h3 className="px-1 text-[15px] font-semibold">Sem evento</h3> : null}
              {looseLists.map(listCard)}
            </section>
          ) : null}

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
                  {eventsDone.map((event) => (
                    <button key={event.id} type="button" className="card flex min-h-12 w-full items-center justify-between gap-2 px-4 text-left" onClick={() => openSheet(`/listas/e/${encodeURIComponent(event.id)}/config`)}>
                      <span className="truncate text-[15px] font-semibold text-muted">{event.name}</span>
                      <span className="pill shrink-0 bg-ink/8 text-muted">Arquivado</span>
                    </button>
                  ))}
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
