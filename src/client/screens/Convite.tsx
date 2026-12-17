import { Loader2, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { InvitePreview } from '../../shared/contract'
import { ApiFailure, api } from '../api'
import { Avatar } from '../components/Avatar'
import { Logo } from '../components/Logo'
import { groupPath, navigate, replaceRoute } from '../router'
import { useApp } from '../store'

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; preview: InvitePreview }

export function ConviteScreen({ token }: { token: string }) {
  const { account, join } = useApp()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [newMode, setNewMode] = useState(false)
  const [name, setName] = useState('')

  useEffect(() => {
    let active = true
    api
      .invitePreview(token)
      .then((preview) => {
        if (active) setLoad({ status: 'ready', preview })
      })
      .catch((failure: unknown) => {
        if (active) setLoad({ status: 'error', message: failure instanceof ApiFailure ? failure.message : 'Não foi possível abrir o convite.' })
      })
    return () => {
      active = false
    }
  }, [token])

  const enter = async (input: { memberId: string } | { newName: string }) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      replaceRoute(groupPath(await join(token, input)))
    } catch (failure) {
      setError(failure instanceof ApiFailure ? failure.message : 'Algo deu errado. Tente de novo.')
      setBusy(false)
    }
  }

  const submitName = (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (clean) void enter({ newName: clean })
  }

  const nameForm = (
    <form onSubmit={submitName} className="space-y-3">
      <div>
        <label htmlFor="invite-name" className="label">
          Seu nome no grupo
        </label>
        <input
          id="invite-name"
          className="field"
          value={name}
          maxLength={40}
          autoComplete="off"
          enterKeyHint="done"
          placeholder="Como o pessoal te chama"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <button type="submit" className="btn-primary w-full" disabled={busy || !name.trim()}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <UserPlus size={18} />} Entrar no grupo
      </button>
    </form>
  )

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex flex-col items-center text-center">
          <Logo size={72} />
          {load.status === 'ready' ? (
            <>
              <p className="mt-3 text-sm text-muted">Você foi convidado para</p>
              <h1 className="mt-1 text-2xl font-bold">{load.preview.groupName}</h1>
              <p className="mt-1 text-sm text-muted">
                {load.preview.members} {load.preview.members === 1 ? 'pessoa' : 'pessoas'} no grupo
              </p>
            </>
          ) : (
            <h1 className="mt-3 text-2xl font-bold">Convite</h1>
          )}
        </div>

        {load.status === 'loading' ? (
          <p className="flex items-center justify-center gap-2 text-sm text-muted">
            <Loader2 size={16} className="animate-spin" /> Abrindo o convite...
          </p>
        ) : null}

        {load.status === 'error' ? (
          <div className="card space-y-3 p-5 text-center">
            <p role="alert" className="text-sm text-negative">
              {load.message}
            </p>
            <button type="button" className="btn-soft w-full" onClick={() => navigate('/')}>
              Ir para meus grupos
            </button>
          </div>
        ) : null}

        {load.status === 'ready' && load.preview.memberGroupId ? (
          <div className="card space-y-3 p-5 text-center">
            <p className="text-sm text-muted">Você já faz parte deste grupo.</p>
            <button type="button" className="btn-primary w-full" onClick={() => replaceRoute(groupPath(load.preview.memberGroupId ?? ''))}>
              Abrir grupo
            </button>
          </div>
        ) : null}

        {load.status === 'ready' && !load.preview.memberGroupId && load.preview.archived ? (
          <div className="card space-y-3 p-5 text-center">
            <p className="text-sm text-muted">Este grupo está arquivado e não aceita novas pessoas.</p>
            <button type="button" className="btn-soft w-full" onClick={() => navigate('/')}>
              Ir para meus grupos
            </button>
          </div>
        ) : null}

        {load.status === 'ready' && !load.preview.memberGroupId && !load.preview.archived ? (
          <div className="space-y-4">
            {load.preview.unclaimed.length > 0 ? (
              <>
                <div className="text-center">
                  <h2 className="text-lg font-bold">Quem é você?</h2>
                  <p className="mt-1 text-sm text-muted">Se você já aparece nas despesas, toque no seu nome. Depois não dá para trocar.</p>
                </div>
                <ul className="card divide-y divide-line overflow-hidden">
                  {load.preview.unclaimed.map((member) => (
                    <li key={member.id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void enter({ memberId: member.id })}
                        className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-ink/[0.03] disabled:opacity-60"
                      >
                        <Avatar name={member.name} src={member.avatar} />
                        <span className="flex-1 font-medium">{member.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {newMode ? (
                  nameForm
                ) : (
                  <button type="button" className="btn-soft w-full" disabled={busy} onClick={() => setNewMode(true)}>
                    <UserPlus size={18} /> Sou novo
                  </button>
                )}
              </>
            ) : (
              nameForm
            )}
            {error ? (
              <p role="alert" className="text-center text-sm text-negative">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
        <p className="text-center text-sm text-muted">Conta: {account?.email}</p>
      </div>
    </div>
  )
}
