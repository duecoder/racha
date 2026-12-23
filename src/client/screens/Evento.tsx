import { CalendarDays, ChevronLeft, MapPin, Plus, Settings, UserX } from 'lucide-react'
import { formatBRL } from '../../shared/money'
import { eventStats } from '../../shared/shopping'
import { ProgressBar, UnpricedNote, period, progressText, spendingText } from '../components/ShoppingBits'
import { ShoppingEventSkeleton } from '../components/Skeleton'
import { inGroup, openSheet } from '../router'
import { useShopping } from '../shopping'
import { useApp } from '../store'
import { ListCard } from './Listas'

export function Evento({ id }: { id: string }) {
  const { state } = useApp()
  const { data, failed, reload } = useShopping()

  if (!data) {
    return failed ? (
      <div className="card space-y-3 p-6 text-center">
        <p className="text-muted">Não foi possível carregar o evento.</p>
        <button type="button" className="btn-soft min-h-10 px-4" onClick={() => void reload()}>
          Tentar de novo
        </button>
      </div>
    ) : (
      <ShoppingEventSkeleton />
    )
  }

  const event = data.events.find((candidate) => candidate.id === id)
  const back = (
    <a href={`#${inGroup('/listas')}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
      <ChevronLeft size={18} /> Eventos
    </a>
  )
  if (!event) {
    return (
      <div className="space-y-4">
        {back}
        <p className="card p-6 text-center text-muted">Esse evento não existe mais.</p>
      </div>
    )
  }

  const lists = data.lists.filter((list) => list.eventId === event.id && !list.archived)
  const archivedLists = data.lists.filter((list) => list.eventId === event.id && list.archived)
  const ids = new Set(lists.map((list) => list.id))
  const items = data.items.filter((item) => ids.has(item.listId))
  const stats = eventStats(event, lists, items, data.purchases)
  const readOnly = state?.archived === true || event.archived
  const when = period(event)
  const over = stats.remaining !== null && stats.remaining < 0
  const base = `/listas/e/${encodeURIComponent(event.id)}`

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        {back}
        {state?.archived === true ? null : (
          <button type="button" className="icon-btn bg-raised hover:bg-overlay" aria-label="Configurar evento" onClick={() => openSheet(`${base}/config`)}>
            <Settings size={20} />
          </button>
        )}
      </div>

      <section className="card space-y-3 p-4" aria-label="Resumo do evento">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-bold">{event.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
              {when ? (
                <span className="inline-flex items-center gap-1">
                  <CalendarDays size={14} aria-hidden="true" /> {when}
                </span>
              ) : null}
              {event.location ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={14} aria-hidden="true" /> {event.location}
                </span>
              ) : null}
            </div>
          </div>
          {event.archived ? <span className="pill shrink-0 bg-ink/8 text-muted">Arquivado</span> : <span className="shrink-0 text-2xl font-bold">{stats.progress.percent}%</span>}
        </div>
        <ProgressBar percent={stats.progress.percent} label={`Progresso de ${event.name}`} />
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] text-muted">
          <span>{progressText(stats.progress)}</span>
          <span className="font-semibold text-ink">{spendingText(stats.spending)}</span>
        </div>
        {stats.budget !== null && stats.remaining !== null ? (
          <p className={`text-[13px] ${over ? 'text-negative' : 'text-muted'}`}>
            Orçamento {formatBRL(stats.budget)} · {over ? 'acima em' : 'ainda cabe'} {formatBRL(Math.abs(stats.remaining))}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {stats.unassigned > 0 ? (
            <span className="pill bg-ink/8 text-muted">
              <UserX size={12} className="mr-1" aria-hidden="true" />
              {stats.unassigned} {stats.unassigned === 1 ? 'item sem responsável' : 'itens sem responsável'}
            </span>
          ) : null}
          <UnpricedNote spending={stats.spending} />
        </div>
      </section>

      <section className="space-y-3" aria-label="Listas do evento">
        {readOnly ? null : (
          <button type="button" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-brand hover:bg-ink/6" onClick={() => openSheet(`${base}/nova`)}>
            <Plus size={16} /> Nova lista
          </button>
        )}
        {lists.length === 0 ? <p className="card p-5 text-center text-[13px] text-muted">Este evento ainda não tem listas.</p> : null}
        {lists.map((list) => (
          <ListCard key={list.id} list={list} items={data.items.filter((item) => item.listId === list.id)} purchases={data.purchases} />
        ))}
        {archivedLists.length > 0 ? (
          <>
            <h3 className="px-1 pt-2 text-sm font-semibold text-muted">Arquivadas</h3>
            {archivedLists.map((list) => (
              <ListCard key={list.id} list={list} items={data.items.filter((item) => item.listId === list.id)} purchases={data.purchases} />
            ))}
          </>
        ) : null}
      </section>
    </div>
  )
}
