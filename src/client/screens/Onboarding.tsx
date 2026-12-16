import { Loader2, Lock, Users } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { LIMITS } from '../../shared/contract'
import { PIX_KIND_LABEL, normalizePixKey } from '../../shared/pix'
import { ApiFailure, api } from '../api'
import { Logo } from '../components/Logo'
import { Wordmark } from '../components/Wordmark'
import { useApp } from '../store'

export function Onboarding() {
  const { account, reloadAccount, logout } = useApp()
  const [name, setName] = useState(account?.googleLinked ? (account.name ?? '') : '')
  const [pix, setPix] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!account) return null

  const clean = name.trim().replace(/\s+/g, ' ')
  const typedPix = normalizePixKey(pix)
  const pixInvalid = pix.trim() !== '' && !typedPix

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !clean || pixInvalid) return
    setBusy(true)
    setError(null)
    try {
      await api.completeOnboarding(clean, typedPix?.key ?? null)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      await reloadAccount()
      window.scrollTo(0, 0)
    } catch (failure) {
      setError(failure instanceof ApiFailure ? failure.message : 'Algo deu errado. Tente de novo.')
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 py-8">
      <div className="card-hero w-full max-w-sm space-y-5 p-7">
        <div className="glow pointer-events-none absolute -top-28 left-1/2 size-80 -translate-x-1/2" aria-hidden="true" />
        <div className="relative flex flex-col items-center gap-2 text-center">
          <Logo size={72} />
          <h1 className="mt-2 text-ink">
            <Wordmark height={22} />
          </h1>
          <p className="mt-2 text-xl font-bold">Bem-vindo! Falta pouco.</p>
          <p className="text-sm text-muted">Só precisamos saber como seus amigos te chamam.</p>
        </div>

        <form onSubmit={(event) => void submit(event)} className="relative space-y-5">
          <div className="space-y-2">
            <label htmlFor="onboarding-name" className="label">
              Seu nome
            </label>
            <input
              id="onboarding-name"
              className="field"
              value={name}
              maxLength={LIMITS.nameMax}
              autoComplete="name"
              enterKeyHint="next"
              placeholder="Como você quer ser chamado"
              onChange={(event) => setName(event.target.value)}
            />
            <p className="flex items-start gap-2 px-1 text-xs text-muted">
              <Users size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>É assim que você aparece nos grupos. Em cada grupo você pode usar um apelido diferente.</span>
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="onboarding-pix" className="label">
              Chave Pix <span className="font-normal text-muted">(opcional)</span>
            </label>
            <input
              id="onboarding-pix"
              className="field"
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
            <p className={`flex items-start gap-2 px-1 text-xs ${pixInvalid ? 'text-negative' : 'text-muted'}`}>
              <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                {pixInvalid
                  ? 'Chave inválida. Confira o número ou o e-mail.'
                  : typedPix
                    ? `${PIX_KIND_LABEL[typedPix.kind]}. Só quem está nos seus grupos vê e pode copiar para te pagar.`
                    : 'Quem está nos seus grupos poderá copiar para te pagar. Pode deixar em branco e preencher depois em Meu perfil.'}
              </span>
            </p>
          </div>

          <button type="submit" className="btn-primary w-full" disabled={busy || !clean || pixInvalid}>
            {busy ? (
              <>
                <Loader2 size={18} className="animate-spin" /> Salvando...
              </>
            ) : (
              'Continuar'
            )}
          </button>
          {error ? (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          ) : null}
        </form>

        <p className="relative text-center text-xs text-muted">
          Entrando como {account.email}.{' '}
          <button type="button" className="underline hover:text-ink" onClick={() => void logout()}>
            Não é você? Sair
          </button>
        </p>
      </div>
    </div>
  )
}
