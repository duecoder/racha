import { Check, ChevronRight, LoaderCircle, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useInvite } from '../actions'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { IconBadge } from '../components/IconBadge'
import { ListSkeleton } from '../components/Skeleton'
import { Select } from '../components/Select'
import { formatBRL } from '../../shared/money'
import { openSheet } from '../router'
import { useApp } from '../store'

export function RenameRow({ id, name, onDone }: { id: string; name: string; onDone: () => void }) {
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
  const [choosing, setChoosing] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const invite = useInvite()

  const prioritize = async (memberId: string, receiverId: string | null) => {
    setChoosing(null)
    setSaving(memberId)
    await mutate(() => api.setPriority(memberId, receiverId))
    setSaving(null)
  }

  if (!state) return <ListSkeleton />

  return (
    <div className="space-y-4">
      {state.archived ? null : (
        <button type="button" className="flex min-h-12 w-full items-center gap-3 rounded-full bg-raised px-5 text-left text-[15px] font-semibold hover:bg-overlay" onClick={invite}>
          <IconBadge>
            <UserPlus size={16} />
          </IconBadge>
          Convidar pessoas
        </button>
      )}

      <ul className="card overflow-hidden">
        {state.members.map((member) => {
          const balance = state.balances.find((item) => item.memberId === member.id)
          const net = balance?.net ?? 0
          const tone = net > 0 ? 'text-positive' : net < 0 ? 'text-negative' : 'text-muted'
          const priorityName = member.priorityReceiverId
            ? (state.members.find((item) => item.id === member.priorityReceiverId)?.name ?? 'alguém')
            : null
          return (
            <li key={member.id}>
              <button
                type="button"
                className="flex min-h-[72px] w-full items-center gap-3.5 px-5 py-3 text-left hover:bg-ink/4 lg:px-6"
                onClick={() => openSheet(`/pessoa/${member.id}`)}
                aria-label={`Abrir perfil de ${member.name}`}
              >
                <Avatar name={member.name} src={member.avatar} size={44} online={online.includes(member.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-medium">{member.name}</span>
                    {member.id === meId ? <span className="shrink-0 text-xs font-semibold text-brand">você</span> : null}
                    {member.owner ? <span className="shrink-0 rounded-full bg-brand/14 px-2 py-0.5 text-[11px] font-semibold text-brand">Dono</span> : null}
                    {!member.claimed ? <span className="shrink-0 rounded-full bg-ink/8 px-2 py-0.5 text-[11px] font-semibold text-muted">Sem conta</span> : null}
                  </span>
                  <span className="block text-xs text-muted">
                    Pagou {formatBRL(balance?.paidExpenses ?? 0)} · Consumiu {formatBRL(balance?.consumedExpenses ?? 0)}
                  </span>
                </span>
                <span className={`shrink-0 text-right text-[15px] font-semibold ${tone}`}>
                  {net > 0 ? '+' : net < 0 ? '−' : ''}
                  {formatBRL(Math.abs(net))}
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted" />
              </button>
              {member.canEdit === false ? (
                priorityName ? <p className="max-w-full truncate px-5 pb-3 pl-[78px] text-xs text-muted lg:pl-[82px]">Paga primeiro a {priorityName}</p> : null
              ) : (
                <div className="px-5 pb-3 pl-[78px] lg:pl-[82px]">
                  <button
                    type="button"
                    className="flex max-w-full items-center gap-1.5 text-xs font-semibold text-brand-text"
                    aria-busy={saving === member.id}
                    disabled={saving !== null}
                    onClick={() => setChoosing(choosing === member.id ? null : member.id)}
                    aria-expanded={choosing === member.id}
                  >
                    {saving === member.id ? <LoaderCircle size={14} className="shrink-0 animate-spin" aria-hidden="true" /> : null}
                    <span className="truncate">{saving === member.id ? 'Salvando...' : priorityName ? `Paga primeiro a ${priorityName}` : 'Definir recebedor prioritário'}</span>
                  </button>
                  {choosing === member.id ? (
                    <div className="pt-2">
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
                        onChange={(value) => void prioritize(member.id, value === '' ? null : value)}
                      />
                      <p className="mt-1.5 text-xs text-muted">Em "Como acertar", o maior valor que {member.name} paga vai para essa pessoa, quando ela tiver a receber.</p>
                    </div>
                  ) : null}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
