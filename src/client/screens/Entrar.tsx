import { KeyRound, Loader2 } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Logo } from '../components/Logo'
import { Wordmark } from '../components/Wordmark'
import { useApp } from '../store'

export function Entrar() {
  const { login, loginError, loggingIn, notice } = useApp()
  const [code, setCode] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void login(code)
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8">
      <form onSubmit={submit} className="card-hero w-full max-w-sm space-y-5 p-7">
        <div className="pointer-events-none absolute -top-20 left-1/2 size-56 -translate-x-1/2 rounded-full bg-brand/12 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col items-center gap-2 text-center">
          <Logo size={96} />
          <h1 className="mt-3 mb-1 text-ink"><Wordmark height={26} /></h1>
          <p className="text-sm text-muted">Digite o código de acesso para entrar no grupo.</p>
        </div>
        {notice ? <p className="rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-text">{notice}</p> : null}
        <div className="relative">
          <label htmlFor="code" className="label">
            Código de acesso
          </label>
          <div className="relative">
            <KeyRound size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input
              id="code"
              className="field pl-10"
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-invalid={loginError ? true : undefined}
              aria-describedby={loginError ? 'code-error' : undefined}
              autoFocus
            />
          </div>
          {loginError ? (
            <p id="code-error" role="alert" className="mt-2 text-sm text-negative">
              {loginError}
            </p>
          ) : null}
        </div>
        <button type="submit" className="btn-primary relative w-full" disabled={loggingIn}>
          {loggingIn ? (
            <>
              <Loader2 size={18} className="animate-spin" /> Entrando...
            </>
          ) : (
            'Entrar'
          )}
        </button>
      </form>
    </div>
  )
}
