import { Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { entrySearchText, matchesQuery } from '../../shared/search'
import { dayLabel, monthLabel } from '../format'
import type { Entry } from '../../shared/contract'
import { ActivityItem } from '../components/ActivityItem'
import { ListSkeleton } from '../components/Skeleton'
import { makeNames } from '../names'
import { useApp } from '../store'
import { openEntry } from './Resumo'

export function Atividade() {
  const { state, meId } = useApp()
  const [query, setQuery] = useState('')

  const names = useMemo(() => (state ? makeNames(state) : null), [state])
  const index = useMemo(() => {
    if (!state || !names) return []
    return state.entries.map((entry) => ({ entry, text: entrySearchText(entry, names, `${dayLabel(entry.date)} ${monthLabel(entry.date)}`) }))
  }, [state, names])

  if (!state || !names) return <ListSkeleton />

  if (state.entries.length === 0) {
    return <p className="card p-6 text-center text-muted">Nenhuma despesa ainda. Bora lançar a primeira?</p>
  }

  const searching = query.trim() !== ''
  const visible = searching ? index.filter((item) => matchesQuery(item.text, query)).map((item) => item.entry) : state.entries

  const groups: { month: string; entries: Entry[] }[] = []
  for (const entry of visible) {
    const month = monthLabel(entry.date)
    const last = groups[groups.length - 1]
    if (last && last.month === month) last.entries.push(entry)
    else groups.push({ month, entries: [entry] })
  }

  return (
    <div className="space-y-5">
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="text"
          className="field w-full pl-10 pr-10"
          placeholder="Buscar por nome, valor ou pessoa"
          aria-label="Buscar nas atividades"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
          enterKeyHint="search"
        />
        {query !== '' && (
          <button
            type="button"
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted"
            aria-label="Limpar busca"
            onClick={() => setQuery('')}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {searching && (
        <p className="px-1 text-sm text-muted" aria-live="polite">
          {visible.length === 0 ? 'Nada encontrado.' : `${visible.length} ${visible.length === 1 ? 'resultado' : 'resultados'}`}
        </p>
      )}

      {groups.map((group) => (
        <section key={group.month} aria-label={group.month}>
          <h2 className="mb-2 px-1 text-sm font-semibold tracking-wide text-muted first-letter:uppercase">{group.month}</h2>
          <div className="card overflow-hidden">
            {group.entries.map((entry) => (
              <ActivityItem key={entry.id} entry={entry} names={names} meId={meId} onOpen={openEntry} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
