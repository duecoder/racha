import { Camera, LogOut, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiFailure, api } from '../api'
import { PhotoAvatar } from '../components/PhotoAvatar'
import { Sheet, useSheetClose } from '../components/Sheet'
import { ImageError, toAvatar } from '../image'
import { PIX_KIND_LABEL, formatPixKey, normalizePixKey } from '../../shared/pix'
import { useApp } from '../store'
import { useToast } from '../toast'

export function PerfilSheet({ fallback }: { fallback: string }) {
  const { account, reloadAccount, logout, deleteAccount } = useApp()
  const toast = useToast()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(account?.name ?? '')
  const [pix, setPix] = useState(account?.pixKey ? formatPixKey(account.pixKey) : '')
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

  const typedPix = normalizePixKey(pix)
  const pixDirty = (account.pixKey ?? '') !== (typedPix?.key ?? '')
  const pixInvalid = pix.trim() !== '' && !typedPix

  const savePix = (event: FormEvent) => {
    event.preventDefault()
    if (pixInvalid || !pixDirty) return
    void run(async () => {
      const result = await api.setMyPix(typedPix?.key ?? null)
      setPix(result.pixKey ? formatPixKey(result.pixKey) : '')
    }, typedPix ? 'Chave Pix salva' : 'Chave Pix removida')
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
      toast.show(error instanceof ApiFailure ? error.message : 'Não foi possível excluir a conta.', { tone: 'error' })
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
          <PhotoAvatar name={account.name} src={account.avatar} size={144} />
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
          <p className="px-1 text-xs text-muted">Muda o seu nome nos grupos em que você ainda usa o nome da conta. Apelidos que você definiu em um grupo ficam como estão.</p>
        </form>
        <form onSubmit={savePix} className="space-y-2">
          <label htmlFor="profile-pix" className="label">
            Chave Pix
          </label>
          <div className="flex gap-2">
            <input
              id="profile-pix"
              className="field flex-1"
              value={pix}
              maxLength={80}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="done"
              placeholder="CPF, celular, e-mail ou chave aleatória"
              aria-invalid={pixInvalid}
              onChange={(event) => setPix(event.target.value)}
            />
            <button type="submit" className="btn-primary shrink-0" disabled={busy || pixInvalid || !pixDirty}>
              Salvar
            </button>
          </div>
          <p className={`px-1 text-xs ${pixInvalid ? 'text-negative' : 'text-muted'}`}>
            {pixInvalid
              ? 'Chave inválida. Confira o número ou o e-mail.'
              : typedPix
                ? `${PIX_KIND_LABEL[typedPix.kind]}. Quem está nos seus grupos pode copiar para te pagar.`
                : 'Opcional. Quem está nos seus grupos poderá copiar para te pagar.'}
          </p>
        </form>
        <div>
          <span className="label">E-mail</span>
          <p className="truncate px-1 text-[15px] text-muted">{account.email}</p>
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
