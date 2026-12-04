import { monthLabel } from '../format'
import type { Entry } from '../../shared/contract'
import { ActivityItem } from '../components/ActivityItem'
import { ListSkeleton } from '../components/Skeleton'
import { makeNames } from '../names'
import { useApp } from '../store'
import { openEntry } from './Resumo'

export function Atividade() {
  const { state, meId } = useApp()
  if (!state) return <ListSkeleton />

  if (state.entries.length === 0) {
    return <p className="card p-6 text-center text-muted">Nenhuma despesa ainda. Bora lançar a primeira?</p>
  }

  const names = makeNames(state)
  const groups: { month: string; entries: Entry[] }[] = []
  for (const entry of state.entries) {
    const month = monthLabel(entry.date)
    const last = groups[groups.length - 1]
    if (last && last.month === month) last.entries.push(entry)
    else groups.push({ month, entries: [entry] })
  }

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.month} aria-label={group.month}>
          <h2 className="mb-2 px-1 text-sm font-semibold text-muted first-letter:uppercase">{group.month}</h2>
          <div className="card divide-y divide-line overflow-hidden">
            {group.entries.map((entry) => (
              <ActivityItem key={entry.id} entry={entry} names={names} meId={meId} onOpen={openEntry} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
