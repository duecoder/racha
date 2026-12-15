import { Loader2, Plus } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiFailure } from '../api'
import { Avatar } from '../components/Avatar'
import { Logo } from '../components/Logo'
import { useApp } from '../store'

export function IdentityScreen() {
  const { state, account, claim, logout } = useApp()
  const [name, setName] = useState(account?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const free = (state?.members ?? []).filter((member) => !member.claimed)

  const run = async (input: { memberId: string } | { newName: string }) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await claim(input)
    } catch (failure) {
      setError(failure instanceof ApiFailure ? failure.message : 'Algo deu errado. Tente de novo.')
      setBusy(false)
    }
  }

  const create = (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (clean) void run({ newName: clean })
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center text-center">
          <Logo size={72} />
          <h1 className="mt-3 text-2xl font-bold">Quem é você?</h1>
          <p className="mt-1 text-sm text-muted">
            {free.length > 0 ? 'Se você já aparece nas despesas, toque no seu nome. Depois não dá para trocar.' : 'Confirme o nome que o grupo vai ver.'}
          </p>
        </div>
        {free.length > 0 ? (
          <ul className="card divide-y divide-line overflow-hidden">
            {free.map((member) => (
              <li key={member.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run({ memberId: member.id })}
                  className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-ink/[0.03] disabled:opacity-60"
                >
                  <Avatar name={member.name} src={member.avatar} />
                  <span className="flex-1 font-medium">{member.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <form onSubmit={create} className="space-y-2">
          <label htmlFor="new-person" className="label">
            {free.length > 0 ? 'Não está na lista? Entre como novo' : 'Seu nome no grupo'}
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
            <button type="submit" className="btn-primary shrink-0" disabled={busy || !name.trim()}>
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />} Entrar
            </button>
          </div>
        </form>
        {error ? (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        ) : null}
        <p className="text-center text-sm text-muted">
          Conta: {account?.email}{' '}
          <button type="button" className="font-semibold text-brand-text" onClick={() => void logout()}>
            Sair
          </button>
        </p>
      </div>
    </div>
  )
}
