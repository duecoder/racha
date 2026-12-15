import { ArrowRightLeft, CheckCircle2, ChevronRight, Plus, Share2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Entry, Transfer } from '../../shared/contract'
import { formatBRL } from '../../shared/money'
import { pixCopyPaste } from '../../shared/pix'
import { useInvite } from '../actions'
import { Avatar } from '../components/Avatar'
import { CopyPixButton } from '../components/CopyPixButton'
import { ActivityItem } from '../components/ActivityItem'
import { SummarySkeleton } from '../components/Skeleton'
import { makeNames } from '../names'
import type { Names } from '../names'
import { inGroup, navigate, openSheet } from '../router'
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

function QuickAction({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group flex flex-1 flex-col items-center gap-2 text-[13px] font-medium">
      <span className="inline-flex size-14 items-center justify-center rounded-full bg-raised text-brand group-hover:bg-overlay">
        {icon}
      </span>
      {label}
    </button>
  )
}

export function Resumo() {
  const { state, meId } = useApp()
  const invite = useInvite()
  if (!state) return <SummarySkeleton />

  const names = makeNames(state)
  const mine = state.balances.find((balance) => balance.memberId === meId)
  const net = mine?.net ?? 0

  const involvesMe = (transfer: Transfer) => transfer.from === meId || transfer.to === meId
  const settlements = [...state.settlements].sort((a, b) => Number(involvesMe(b)) - Number(involvesMe(a)))
  const recent = state.entries.slice(0, 5)

  let status = 'Tudo certo'
  let tone = 'text-ink'
  let pill = 'bg-ink/8 text-muted'
  if (net > 0) {
    status = 'Te devem'
    tone = 'text-positive'
    pill = 'bg-positive/14 text-positive'
  } else if (net < 0) {
    status = 'Você deve'
    tone = 'text-negative'
    pill = 'bg-negative/14 text-negative'
  }

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6">
      <div className="space-y-5">
        <section className="card-hero p-6" aria-label="Seu saldo">
          <div className="glow pointer-events-none absolute -top-24 -right-24 size-72" aria-hidden="true" />
          <div className="relative flex items-center justify-between">
            <p className="text-sm font-medium text-muted">Seu saldo</p>
            <span className={`pill ${pill}`}>{status}</span>
          </div>
          <p className={`relative mt-3 text-[44px] leading-none font-bold tracking-tight ${tone}`}>
            {formatBRL(Math.abs(net))}
          </p>
          <div className="relative mt-7 flex gap-3">
            {state.archived ? null : (
              <>
                <QuickAction icon={<Plus size={24} />} label="Despesa" onClick={() => openSheet('/despesa')} />
                <QuickAction icon={<ArrowRightLeft size={22} />} label="Acerto" onClick={() => openSheet('/acerto')} />
              </>
            )}
            <QuickAction icon={<Share2 size={22} />} label="Convidar" onClick={invite} />
          </div>
          <dl className="relative mt-7 grid grid-cols-2 gap-3">
            <div className="rounded-control bg-bg/60 p-4">
              <dt className="text-xs text-muted">Total do grupo</dt>
              <dd className="mt-1 text-lg font-semibold">{formatBRL(state.totalSpent)}</dd>
            </div>
            <div className="rounded-control bg-bg/60 p-4">
              <dt className="text-xs text-muted">Você pagou</dt>
              <dd className="mt-1 text-lg font-semibold">{formatBRL(mine?.paidExpenses ?? 0)}</dd>
            </div>
          </dl>
        </section>

        <section className="card overflow-hidden" aria-label="Como acertar">
          <h2 className="px-5 pt-5 pb-2 text-lg font-bold">Como acertar</h2>
          {settlements.length === 0 ? (
            <p className="flex items-center gap-2 px-5 pb-5 text-sm text-muted">
              <CheckCircle2 size={18} className="text-positive" /> Ninguém deve nada a ninguém.
            </p>
          ) : (
            <ul>
              {settlements.map((transfer) => {
                const mineTransfer = involvesMe(transfer)
                const youPay = transfer.from === meId
                const otherId = youPay ? transfer.to : transfer.from
                const payee = youPay ? state.members.find((member) => member.id === transfer.to) : undefined
                return (
                  <li key={`${transfer.from}-${transfer.to}`} className="flex items-center hover:bg-ink/4">
                    <button
                      type="button"
                      className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3.5 py-3 pl-5 text-left"
                      onClick={() =>
                        state.archived ? undefined : openSheet(`/acerto?from=${transfer.from}&to=${transfer.to}&amount=${transfer.amount}`)
                      }
                      aria-label={`Registrar acerto: ${transferText(transfer, meId, names)}`}
                    >
                      <Avatar name={names(otherId)} src={state.members.find((member) => member.id === otherId)?.avatar} size={44} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[15px] font-semibold ${mineTransfer ? '' : 'text-muted'}`}>
                          {transfer.from === meId ? 'Você' : names(transfer.from)} → {transfer.to === meId ? 'você' : names(transfer.to)}
                        </span>
                        <span className="block text-[13px] text-muted">
                          {youPay ? 'Você deve pagar' : transfer.to === meId ? 'Você tem a receber' : 'Entre outros'}
                        </span>
                      </span>
                      <span className={`shrink-0 text-[15px] font-semibold ${youPay ? 'text-negative' : transfer.to === meId ? 'text-positive' : 'text-ink'}`}>
                        {formatBRL(transfer.amount)}
                      </span>
                      <ChevronRight size={18} className={`shrink-0 text-muted ${payee?.pix ? '' : 'mr-5'}`} />
                    </button>
                    {payee?.pix ? (
                      <span className="shrink-0 pr-4 pl-2">
                        <CopyPixButton
                          text={pixCopyPaste({ key: payee.pix, name: payee.name, amount: transfer.amount })}
                          label={`Copiar Pix de ${formatBRL(transfer.amount)} para ${payee.name}`}
                          done={`Pix copia e cola de ${formatBRL(transfer.amount)} copiado`}
                        />
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="card overflow-hidden" aria-label="Últimos lançamentos">
        <div className="flex items-center justify-between px-5 pt-5 pb-2">
          <h2 className="text-lg font-bold">Últimos lançamentos</h2>
          {state.entries.length > 5 ? (
            <button type="button" className="min-h-11 text-sm font-semibold text-brand" onClick={() => navigate(inGroup('/atividade'))}>
              Ver tudo
            </button>
          ) : null}
        </div>
        {recent.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-muted">Nenhuma despesa ainda. Bora lançar a primeira?</p>
        ) : (
          <div>
            {recent.map((entry) => (
              <ActivityItem key={entry.id} entry={entry} names={names} meId={meId} onOpen={openEntry} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
