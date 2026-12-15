import { Check, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useInvite } from '../actions'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { CopyPixButton } from '../components/CopyPixButton'
import { ListSkeleton } from '../components/Skeleton'
import { Select } from '../components/Select'
import { formatBRL } from '../../shared/money'
import { useApp } from '../store'

function RenameRow({ id, name, onDone }: { id: string; name: string; onDone: () => void }) {
  const { mutate } = useApp()
  const [value, setValue] = useState(name)
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const clean = value.trim()
    if (!clean || saving) return
    if (clean === name) {
      onDone()
      return
    }
    setSaving(true)
    const result = await mutate(() => api.renameMember(id, clean), () => void submit(event))
    setSaving(false)
    if (result) onDone()
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-w-0 flex-1 items-center gap-1">
      <input
        className="field min-w-0 flex-1"
        value={value}
        maxLength={40}
        autoFocus
        aria-label="Novo nome"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onDone()
          }
        }}
      />
      <button type="submit" className="icon-btn text-positive hover:bg-positive/10" aria-label="Salvar nome" disabled={saving}>
        <Check size={20} />
      </button>
      <button type="button" className="icon-btn text-muted hover:bg-ink/6" aria-label="Cancelar" onClick={onDone}>
        <X size={20} />
      </button>
    </form>
  )
}

export function Pessoas() {
  const { state, mutate, meId, online } = useApp()
  const [editing, setEditing] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<string | null>(null)
  const invite = useInvite()

  if (!state) return <ListSkeleton />

  return (
    <div className="space-y-4">
      {state.archived ? null : (
        <button type="button" className="flex min-h-12 w-full items-center gap-3 rounded-full bg-raised px-5 text-left text-[15px] font-semibold hover:bg-overlay" onClick={invite}>
          <UserPlus size={18} className="shrink-0 text-brand" />
          Convidar pessoas
        </button>
      )}

      <ul className="card overflow-hidden">
        {state.members.map((member) => {
          const balance = state.balances.find((item) => item.memberId === member.id)
          const net = balance?.net ?? 0
          const tone = net > 0 ? 'text-positive' : net < 0 ? 'text-negative' : 'text-muted'
          return (
            <li key={member.id} className="flex min-h-[72px] flex-wrap items-center gap-3.5 px-5 py-3 lg:px-6">
              <Avatar name={member.name} src={member.avatar} size={44} online={online.includes(member.id)} />
              {editing === member.id ? (
                <RenameRow id={member.id} name={member.name} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                    {member.canEdit === false ? (
                      <span className="block min-h-8 min-w-0 truncate py-1 font-medium">
                        {member.name}
                        {member.id === meId ? <span className="ml-2 text-xs font-semibold text-brand">você</span> : null}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="-mx-2 block min-h-8 min-w-0 truncate rounded-lg px-2 text-left font-medium hover:bg-ink/6"
                        onClick={() => setEditing(member.id)}
                        aria-label={`Renomear ${member.name}`}
                      >
                        {member.name}
                        {member.id === meId ? <span className="ml-2 text-xs font-semibold text-brand">você</span> : null}
                      </button>
                    )}
                      {member.owner ? <span className="shrink-0 rounded-full bg-brand/14 px-2 py-0.5 text-[11px] font-semibold text-brand">Dono</span> : null}
                      {!member.claimed ? <span className="shrink-0 rounded-full bg-ink/8 px-2 py-0.5 text-[11px] font-semibold text-muted">Sem conta</span> : null}
                    </div>
                    <p className="text-xs text-muted">
                      Pagou {formatBRL(balance?.paidExpenses ?? 0)} · Consumiu {formatBRL(balance?.consumedExpenses ?? 0)}
                    </p>
                    {member.canEdit === false ? (
                      member.priorityReceiverId ? (
                        <p className="mt-0.5 max-w-full truncate text-xs text-muted">
                          Paga primeiro a {state.members.find((item) => item.id === member.priorityReceiverId)?.name ?? 'alguém'}
                        </p>
                      ) : null
                    ) : (
                      <button
                        type="button"
                        className="mt-0.5 block max-w-full truncate text-xs font-semibold text-brand-text"
                        onClick={() => setChoosing(choosing === member.id ? null : member.id)}
                        aria-expanded={choosing === member.id}
                      >
                        {member.priorityReceiverId
                          ? `Paga primeiro a ${state.members.find((item) => item.id === member.priorityReceiverId)?.name ?? 'alguém'}`
                          : 'Definir recebedor prioritário'}
                      </button>
                    )}
                  </div>
                  {member.pix && member.id !== meId ? (
                    <CopyPixButton text={member.pix} label={`Copiar Pix de ${member.name}`} done={`Chave Pix de ${member.name} copiada`} />
                  ) : null}
                  <div className={`shrink-0 text-right text-[15px] font-semibold ${tone}`}>
                    {net > 0 ? '+' : net < 0 ? '−' : ''}
                    {formatBRL(Math.abs(net))}
                  </div>
                </>
              )}
              {choosing === member.id && editing !== member.id ? (
                <div className="basis-full pt-1 pl-[58px]">
                  <label htmlFor={`priority-${member.id}`} className="label">
                    Recebedor prioritário de {member.name}
                  </label>
                  <Select
                    id={`priority-${member.id}`}
                    label={`Recebedor prioritário de ${member.name}`}
                    value={member.priorityReceiverId ?? ''}
                    options={[
                      { value: '', label: 'Ninguém (automático)' },
                      ...state.members.filter((item) => item.id !== member.id).map((item) => ({ value: item.id, label: item.name })),
                    ]}
                    onChange={(value) => {
                      setChoosing(null)
                      void mutate(() => api.setPriority(member.id, value === '' ? null : value))
                    }}
                  />
                  <p className="mt-1.5 text-xs text-muted">Em "Como acertar", o maior valor que {member.name} paga vai para essa pessoa, quando ela tiver a receber.</p>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
