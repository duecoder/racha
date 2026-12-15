import { Camera, LogOut, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiFailure, api } from '../api'
import { Avatar } from '../components/Avatar'
import { Sheet, useSheetClose } from '../components/Sheet'
import { ImageError, toAvatar } from '../image'
import { useApp } from '../store'
import { useToast } from '../toast'

export function PerfilSheet({ fallback }: { fallback: string }) {
  const { account, reloadAccount, logout, deleteAccount } = useApp()
  const toast = useToast()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(account?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  if (!account) return null

  const run = async (action: () => Promise<unknown>, done?: string) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      await reloadAccount()
      if (done) toast.show(done)
    } catch (error) {
      const message = error instanceof ApiFailure || error instanceof ImageError ? error.message : 'Algo deu errado.'
      toast.show(message, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const saveName = (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    if (!clean || clean === account.name) return
    void run(() => api.updateProfile(clean), 'Nome atualizado')
  }

  const pick = (file: File | undefined) => {
    if (file) void run(async () => api.setMyAvatar(await toAvatar(file)))
  }

  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await deleteAccount()
    } catch (error) {
      toast.show(error instanceof ApiFailure ? error.message : 'Não consegui excluir a conta.', { tone: 'error' })
      setBusy(false)
    }
  }

  const footer = confirmingDelete ? (
    <div className="space-y-3">
      <p className="text-sm font-medium">Excluir sua conta? Seu e-mail, foto e nome saem do app. Suas despesas continuam no grupo, sem o seu nome.</p>
      <div className="flex items-center justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => setConfirmingDelete(false)} disabled={busy}>
          Cancelar
        </button>
        <button type="button" className="btn bg-negative-solid text-white hover:bg-negative-solid/90" onClick={() => void remove()} disabled={busy}>
          Excluir conta
        </button>
      </div>
    </div>
  ) : (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-danger" onClick={() => setConfirmingDelete(true)}>
        <Trash2 size={18} /> Excluir conta
      </button>
      <button type="button" className="btn-soft flex-1" onClick={() => void logout()} disabled={busy}>
        <LogOut size={18} /> Sair
      </button>
    </div>
  )

  return (
    <Sheet title="Meu perfil" onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-3">
          <Avatar name={account.name} src={account.avatar} size={88} />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn-soft" disabled={busy} onClick={() => inputRef.current?.click()}>
              <Camera size={18} /> {account.avatar ? 'Trocar foto' : 'Enviar foto'}
            </button>
            {account.avatar ? (
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run(() => api.removeMyAvatar())}>
                Remover foto
              </button>
            ) : null}
            {account.googlePhoto ? (
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run(() => api.useGooglePhoto())}>
                Usar a foto do Google
              </button>
            ) : null}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              pick(file)
            }}
          />
        </div>
        <form onSubmit={saveName} className="space-y-2">
          <label htmlFor="profile-name" className="label">
            Nome
          </label>
          <div className="flex gap-2">
            <input
              id="profile-name"
              className="field flex-1"
              value={name}
              maxLength={40}
              autoComplete="name"
              enterKeyHint="done"
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="btn-primary shrink-0" disabled={busy || !name.trim() || name.trim() === account.name}>
              Salvar
            </button>
          </div>
        </form>
        <div>
          <label htmlFor="profile-email" className="label">
            E-mail
          </label>
          <input id="profile-email" className="field" value={account.email} readOnly aria-readonly="true" />
        </div>
        <p className="text-xs text-muted">
          <a className="underline hover:text-ink" href="/privacidade/" target="_blank" rel="noopener">
            Privacidade
          </a>
          {' · '}
          <a className="underline hover:text-ink" href="/termos/" target="_blank" rel="noopener">
            Termos
          </a>
        </p>
      </div>
    </Sheet>
  )
}
