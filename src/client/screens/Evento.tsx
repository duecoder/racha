import { CalendarDays, ChevronLeft, MapPin, Plus, Settings, UserX } from 'lucide-react'
import { formatBRL } from '../../shared/money'
import { eventStats } from '../../shared/shopping'
import { PhasePill, ProgressBar, UnpricedNote, period, progressText, spendingText } from '../components/ShoppingBits'
import { ListSkeleton } from '../components/Skeleton'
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
        <button type="button" className="btn-soft" onClick={() => void reload()}>
          Tentar de novo
        </button>
      </div>
    ) : (
      <ListSkeleton rows={3} />
    )
  }

  const event = data.events.find((candidate) => candidate.id === id)
  const back = (
    <a href={`#${inGroup('/listas')}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
      <ChevronLeft size={18} /> Listas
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

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        {back}
        {readOnly ? null : (
          <button type="button" className="icon-btn bg-raised hover:bg-overlay" aria-label="Configurar evento" onClick={() => openSheet(`/listas/e/${encodeURIComponent(event.id)}/config`)}>
            <Settings size={20} />
          </button>
        )}
      </div>

      <section className="card-hero space-y-4 p-5" aria-label="Resumo do evento">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-bold">{event.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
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
            <p className="mt-0.5 text-lg font-semibold">{spendingText(stats.spending)}</p>
          </div>
          <div className="rounded-control bg-bg/60 p-3">
            <p className="text-xs text-muted">Orçamento</p>
            <p className="mt-0.5 text-lg font-semibold">{stats.budget === null ? 'Não definido' : formatBRL(stats.budget)}</p>
          </div>
          {stats.budget !== null && stats.remaining !== null ? (
            <div className="col-span-2 rounded-control bg-bg/60 p-3">
              <p className="text-xs text-muted">{over ? 'Acima do orçamento' : 'Ainda cabe'}</p>
              <p className={`mt-0.5 text-lg font-semibold ${over ? 'text-negative' : 'text-positive'}`}>{formatBRL(Math.abs(stats.remaining))}</p>
            </div>
          ) : null}
        </div>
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
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-lg font-semibold">Listas</h3>
          {readOnly ? null : (
            <button type="button" className="btn-soft" onClick={() => openSheet(`/listas/e/${encodeURIComponent(event.id)}/nova`)}>
              <Plus size={16} /> Nova lista
            </button>
          )}
        </div>
        {lists.length === 0 ? <p className="card p-5 text-center text-sm text-muted">Esse evento ainda não tem listas.</p> : null}
        {lists.map((list) => (
          <ListCard key={list.id} list={list} event={event} items={data.items.filter((item) => item.listId === list.id)} purchases={data.purchases} />
        ))}
        {archivedLists.length > 0 ? (
          <>
            <h3 className="px-1 pt-2 text-sm font-semibold text-muted">Arquivadas</h3>
            {archivedLists.map((list) => (
              <ListCard key={list.id} list={list} event={event} items={data.items.filter((item) => item.listId === list.id)} purchases={data.purchases} />
            ))}
          </>
        ) : null}
      </section>
    </div>
  )
}
