import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { Logo } from '../components/Logo'
import { useApp } from '../store'

export function IdentityPicker({ onPicked }: { onPicked: () => void }) {
  const { state, meId, setMe, mutate } = useApp()
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  const choose = (id: string) => {
    setMe(id)
    onPicked()
  }

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (!clean || saving) return
    setSaving(true)
    const member = await mutate(() => api.addMember(clean), () => void add(event))
    setSaving(false)
    if (member) {
      setName('')
      choose(member.id)
    }
  }

  return (
    <div className="space-y-4">
      {state && state.members.length > 0 ? (
        <ul className="card divide-y divide-line overflow-hidden">
          {state.members.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => choose(member.id)}
                aria-current={member.id === meId ? 'true' : undefined}
                className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-ink/[0.03]"
              >
                <Avatar name={member.name} src={member.avatar} />
                <span className="flex-1 font-medium">{member.name}</span>
                {member.id === meId ? <span className="text-sm text-brand-text">você</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Ninguém por aqui ainda. Seja o primeiro!</p>
      )}
      <form onSubmit={(event) => void add(event)} className="space-y-2">
        <label htmlFor="new-person" className="label">
          Não está na lista? Adicione seu nome
        </label>
        <div className="flex gap-2">
          <input
            id="new-person"
            className="field flex-1"
            value={name}
            maxLength={40}
            enterKeyHint="done"
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="btn-primary shrink-0" disabled={saving || !name.trim()}>
            <Plus size={18} /> Adicionar
          </button>
        </div>
      </form>
    </div>
  )
}

export function IdentityScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center text-center">
          <Logo size={72} />
          <h1 className="mt-3 text-2xl font-bold">Quem é você?</h1>
          <p className="mt-1 text-sm text-muted">Toque no seu nome ou adicione um novo. Depois não dá para trocar.</p>
        </div>
        <IdentityPicker onPicked={() => undefined} />
      </div>
    </div>
  )
}
