import { CheckCircle2 } from 'lucide-react'
import type { Entry, Transfer } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { ActivityItem } from '../components/ActivityItem'
import { SummarySkeleton } from '../components/Skeleton'
import { makeNames } from '../names'
import type { Names } from '../names'
import { navigate, openSheet } from '../router'
import { useApp } from '../store'

export function openEntry(entry: Entry): void {
  openSheet(entry.kind === 'payment' ? `/acerto/${entry.id}` : `/despesa/${entry.id}`)
}

function transferText(transfer: Transfer, meId: string | null, names: Names): string {
  const amount = formatBRL(transfer.amount)
  if (transfer.from === meId) return `Você deve ${amount} para ${names(transfer.to)}`
  if (transfer.to === meId) return `${names(transfer.from)} deve ${amount} para você`
  return `${names(transfer.from)} deve ${amount} para ${names(transfer.to)}`
}

export function Resumo() {
  const { state, meId } = useApp()
  if (!state) return <SummarySkeleton />

  const names = makeNames(state)
  const mine = state.balances.find((balance) => balance.memberId === meId)
  const net = mine?.net ?? 0

  const involvesMe = (transfer: Transfer) => transfer.from === meId || transfer.to === meId
  const settlements = [...state.settlements].sort((a, b) => Number(involvesMe(b)) - Number(involvesMe(a)))
  const recent = state.entries.slice(0, 5)

  let headline = 'Tudo certo'
  let tone = 'text-ink'
  if (net > 0) {
    headline = `Te devem ${formatBRL(net)}`
    tone = 'text-positive'
  } else if (net < 0) {
    headline = `Você deve ${formatBRL(-net)}`
    tone = 'text-negative'
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
      <div className="space-y-4">
        <section className="card p-5" aria-label="Seu saldo">
          <p className="text-sm text-muted">Seu saldo</p>
          <p className={`mt-1 text-3xl font-bold tracking-tight ${tone}`}>{headline}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
            <div>
              <dt className="text-xs text-muted">Total do grupo</dt>
              <dd className="font-semibold">{formatBRL(state.totalSpent)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Você pagou</dt>
              <dd className="font-semibold">{formatBRL(mine?.paidExpenses ?? 0)}</dd>
            </div>
          </dl>
        </section>

        <section className="card" aria-label="Como acertar">
          <h2 className="px-4 pt-4 pb-2 font-semibold">Como acertar</h2>
          {settlements.length === 0 ? (
            <p className="flex items-center gap-2 px-4 pb-4 text-sm text-muted">
              <CheckCircle2 size={18} className="text-positive" /> Ninguém deve nada a ninguém.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {settlements.map((transfer) => (
                <li key={`${transfer.from}-${transfer.to}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <span className={`min-w-0 flex-1 basis-48 ${involvesMe(transfer) ? 'font-medium' : 'text-muted'}`}>
                    {transferText(transfer, meId, names)}
                  </span>
                  <button
                    type="button"
                    className="btn-soft"
                    onClick={() =>
                      openSheet(`/acerto?from=${transfer.from}&to=${transfer.to}&amount=${transfer.amount}`)
                    }
                  >
                    Registrar acerto
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card overflow-hidden" aria-label="Últimos lançamentos">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <h2 className="font-semibold">Últimos lançamentos</h2>
          {state.entries.length > 5 ? (
            <button type="button" className="min-h-11 text-sm font-semibold text-brand-text" onClick={() => navigate('/atividade')}>
              Ver tudo
            </button>
          ) : null}
        </div>
        {recent.length === 0 ? (
          <p className="px-4 pb-6 text-sm text-muted">Nenhuma despesa ainda. Bora lançar a primeira?</p>
        ) : (
          <div className="divide-y divide-line">
            {recent.map((entry) => (
              <ActivityItem key={entry.id} entry={entry} names={names} meId={meId} onOpen={openEntry} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
