import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { formatBRL } from '../../shared/money'
import { PhotoAvatar } from '../components/PhotoAvatar'
import { PixCard } from '../components/PixCard'
import { Sheet, useSheetClose } from '../components/Sheet'
import { openSheet } from '../router'
import { useApp } from '../store'
import { RenameRow } from './Pessoas'

export function PessoaSheet({ memberId, fallback }: { memberId: string; fallback: string }) {
  const { state, meId, online } = useApp()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const [editing, setEditing] = useState(false)
  const member = state?.members.find((item) => item.id === memberId)
  const balance = state?.balances.find((item) => item.memberId === memberId)

  if (!state || !member) return null

  const net = balance?.net ?? 0
  const tone = net > 0 ? 'text-positive' : net < 0 ? 'text-negative' : 'text-muted'
  const mine = member.id === meId

  return (
    <Sheet title="Perfil" onClose={close} closing={closing} onClosed={onClosed}>
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <PhotoAvatar name={member.name} src={member.avatar} size={160} online={online.includes(member.id)} />
          {editing ? (
            <>
              <div className="flex w-full">
                <RenameRow id={member.id} name={member.name} onDone={() => setEditing(false)} />
              </div>
              <p className="text-xs text-muted">
                {mine ? 'Esse apelido vale só neste grupo e não muda quando você edita o nome em Meu perfil.' : 'Esse nome vale só neste grupo.'}
              </p>
            </>
          ) : (
            <div className="flex min-w-0 max-w-full items-center justify-center gap-2">
              <h2 className="min-w-0 truncate text-2xl font-bold">{member.name}</h2>
              {member.canEdit === false ? null : (
                <button type="button" className="icon-btn shrink-0 text-muted hover:bg-ink/6" aria-label="Editar nome" onClick={() => setEditing(true)}>
                  <Pencil size={18} />
                </button>
              )}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-1.5 text-[11px] font-semibold">
            {mine ? <span className="rounded-full bg-brand/14 px-2 py-0.5 text-brand">Você</span> : null}
            {member.owner ? <span className="rounded-full bg-brand/14 px-2 py-0.5 text-brand">Dono</span> : null}
            {!member.claimed ? <span className="rounded-full bg-ink/8 px-2 py-0.5 text-muted">Sem conta</span> : null}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="card bg-raised px-2 py-3">
            <p className="text-xs text-muted">Pagou</p>
            <p className="mt-1 text-[15px] font-semibold">{formatBRL(balance?.paidExpenses ?? 0)}</p>
          </div>
          <div className="card bg-raised px-2 py-3">
            <p className="text-xs text-muted">Consumiu</p>
            <p className="mt-1 text-[15px] font-semibold">{formatBRL(balance?.consumedExpenses ?? 0)}</p>
          </div>
          <div className="card bg-raised px-2 py-3">
            <p className="text-xs text-muted">Saldo</p>
            <p className={`mt-1 text-[15px] font-semibold ${tone}`}>
              {net > 0 ? '+' : net < 0 ? '−' : ''}
              {formatBRL(Math.abs(net))}
            </p>
          </div>
        </div>

        {member.pix ? (
          <PixCard name={member.name} pix={member.pix} />
        ) : (
          <div className="card bg-raised space-y-1 p-4">
            <p className="text-sm font-medium text-muted">Chave Pix</p>
            {mine ? (
              <button type="button" className="text-[15px] font-semibold text-brand-text" onClick={() => openSheet('/perfil')}>
                Cadastrar a minha no perfil
              </button>
            ) : (
              <p className="text-[15px]">{member.claimed ? 'Ainda não cadastrou.' : 'Sem conta no app, então sem chave Pix.'}</p>
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}
