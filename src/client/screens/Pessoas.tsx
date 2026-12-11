import { Camera, Check, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { ListSkeleton } from '../components/Skeleton'
import { Select } from '../components/Select'
import { ImageError, toAvatar } from '../image'
import { useToast } from '../toast'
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

function AvatarPicker({ id, name, avatar, online }: { id: string; name: string; avatar?: string; online: boolean }) {
  const { mutate } = useApp()
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file || busy) return
    setBusy(true)
    try {
      const image = await toAvatar(file)
      await mutate(() => api.setAvatar(id, image))
    } catch (error) {
      toast.show(error instanceof ImageError ? error.message : 'Não consegui trocar a foto.', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="relative shrink-0 rounded-full"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label="Trocar minha foto"
      >
        <Avatar name={name} src={avatar} size={44} online={online} />
        <span className="absolute -top-1 -left-1 inline-flex size-5 items-center justify-center rounded-full bg-brand text-on-brand ring-2 ring-surface">
          <Camera size={11} strokeWidth={2.6} />
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          void pick(file)
        }}
      />
    </>
  )
}

export function Pessoas() {
  const { state, mutate, meId, online } = useApp()
  const [editing, setEditing] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  if (!state) return <ListSkeleton />

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (!clean || saving) return
    setSaving(true)
    const member = await mutate(() => api.addMember(clean), () => void add(event))
    setSaving(false)
    if (member) setName('')
  }

  return (
    <div className="space-y-4">
      <form onSubmit={(event) => void add(event)} className="card flex gap-2 p-3">
        <label htmlFor="add-person" className="sr-only">
          Nome da nova pessoa
        </label>
        <input
          id="add-person"
          className="field flex-1"
          placeholder="Adicionar pessoa"
          value={name}
          maxLength={40}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="btn-primary shrink-0" disabled={saving || !name.trim()}>
          <Plus size={18} /> Adicionar
        </button>
      </form>

      <ul className="card overflow-hidden">
        {state.members.map((member) => {
          const balance = state.balances.find((item) => item.memberId === member.id)
          const net = balance?.net ?? 0
          const tone = net > 0 ? 'text-positive' : net < 0 ? 'text-negative' : 'text-muted'
          return (
            <li key={member.id} className="flex min-h-[72px] flex-wrap items-center gap-3.5 px-5 py-3 lg:px-6">
              {member.id === meId ? (
                <AvatarPicker id={member.id} name={member.name} avatar={member.avatar} online={online.includes(member.id)} />
              ) : (
                <Avatar name={member.name} src={member.avatar} size={44} online={online.includes(member.id)} />
              )}
              {editing === member.id ? (
                <RenameRow id={member.id} name={member.name} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="-mx-2 block min-h-8 max-w-full truncate rounded-lg px-2 text-left font-medium hover:bg-ink/6"
                      onClick={() => setEditing(member.id)}
                      aria-label={`Renomear ${member.name}`}
                    >
                      {member.name}
                      {member.id === meId ? <span className="ml-2 text-xs font-semibold text-brand">você</span> : null}
                    </button>
                    <p className="text-xs text-muted">
                      Pagou {formatBRL(balance?.paidExpenses ?? 0)} · Consumiu {formatBRL(balance?.consumedExpenses ?? 0)}
                    </p>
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
                    {member.id === meId && member.avatar ? (
                      <button
                        type="button"
                        className="mt-0.5 text-xs font-semibold text-muted hover:text-ink"
                        onClick={() => void mutate(() => api.removeAvatar(member.id))}
                      >
                        Remover foto
                      </button>
                    ) : null}
                  </div>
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
