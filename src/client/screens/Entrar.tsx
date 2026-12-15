import { ArrowLeft, Loader2, Mail } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react'
import { ApiFailure } from '../api'
import { Logo } from '../components/Logo'
import { Wordmark } from '../components/Wordmark'
import { loadGoogle } from '../google'
import { useApp } from '../store'

const CODE_LENGTH = 6

function messageOf(error: unknown): string {
  return error instanceof ApiFailure ? error.message : 'Algo deu errado. Tente de novo.'
}

function GoogleButton({ clientId, onCredential, onFailure }: { clientId: string; onCredential: (credential: string) => void; onFailure: () => void }) {
  const holder = useRef<HTMLDivElement>(null)
  const credentialRef = useRef(onCredential)
  credentialRef.current = onCredential
  const failureRef = useRef(onFailure)
  failureRef.current = onFailure

  useEffect(() => {
    let active = true
    loadGoogle()
      .then((google) => {
        if (!active || !holder.current) return
        google.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          callback: (response) => {
            if (response.credential) credentialRef.current(response.credential)
          },
        })
        const width = Math.min(360, Math.max(200, Math.round(holder.current.clientWidth)))
        google.renderButton(holder.current, { type: 'standard', theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'pt-BR', width })
      })
      .catch(() => {
        if (active) failureRef.current()
      })
    return () => {
      active = false
    }
  }, [clientId])

  return <div ref={holder} className="flex min-h-11 w-full justify-center" />
}

function CodeInput({ disabled, onComplete, resetKey }: { disabled: boolean; onComplete: (code: string) => void; resetKey: number }) {
  const [digits, setDigits] = useState<string[]>(() => Array.from({ length: CODE_LENGTH }, () => ''))
  const refs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    setDigits(Array.from({ length: CODE_LENGTH }, () => ''))
    refs.current[0]?.focus()
  }, [resetKey])

  const fill = (start: number, text: string) => {
    const only = text.replace(/\D/g, '').slice(0, CODE_LENGTH - start)
    if (only === '') return
    const next = [...digits]
    for (let i = 0; i < only.length; i++) next[start + i] = only[i]!
    setDigits(next)
    refs.current[Math.min(start + only.length, CODE_LENGTH - 1)]?.focus()
    if (next.every((digit) => digit !== '')) onComplete(next.join(''))
  }

  const keyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && digits[index] === '' && index > 0) {
      event.preventDefault()
      setDigits((current) => current.map((digit, i) => (i === index - 1 ? '' : digit)))
      refs.current[index - 1]?.focus()
    } else if (event.key === 'ArrowLeft' && index > 0) refs.current[index - 1]?.focus()
    else if (event.key === 'ArrowRight' && index < CODE_LENGTH - 1) refs.current[index + 1]?.focus()
  }

  const paste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    fill(index, event.clipboardData.getData('text'))
  }

  return (
    <div className="flex justify-between gap-2" role="group" aria-label="Código de 6 dígitos">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(node) => {
            refs.current[index] = node
          }}
          className="field h-14 min-w-0 flex-1 px-0 text-center text-2xl font-semibold"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={CODE_LENGTH}
          aria-label={`Dígito ${index + 1}`}
          value={digit}
          disabled={disabled}
          onChange={(event) => {
            const value = event.target.value.replace(/\D/g, '')
            if (value === '') setDigits((current) => current.map((item, i) => (i === index ? '' : item)))
            else fill(index, value)
          }}
          onKeyDown={(event) => keyDown(index, event)}
          onPaste={(event) => paste(index, event)}
          onFocus={(event) => event.target.select()}
        />
      ))}
    </div>
  )
}

export function Entrar() {
  const { googleClientId, notice, googleLogin, requestCode, verifyCode } = useApp()
  const [email, setEmail] = useState('')
  const [step, setStep] = useState<'start' | 'code'>('start')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [googleFailed, setGoogleFailed] = useState(false)
  const [resendIn, setResendIn] = useState(0)
  const [resetKey, setResetKey] = useState(0)

  useEffect(() => {
    if (resendIn <= 0) return undefined
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  const send = async (event?: FormEvent) => {
    event?.preventDefault()
    const clean = email.trim()
    if (!clean || busy) return
    setBusy(true)
    setError(null)
    try {
      setResendIn(await requestCode(clean))
      setStep('code')
      setResetKey((value) => value + 1)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  const verify = useCallback(
    async (code: string) => {
      if (busy) return
      setBusy(true)
      setError(null)
      try {
        await verifyCode(email.trim(), code)
      } catch (failure) {
        setError(messageOf(failure))
        setResetKey((value) => value + 1)
        setBusy(false)
      }
    },
    [busy, email, verifyCode],
  )

  const withGoogle = useCallback(
    async (credential: string) => {
      setBusy(true)
      setError(null)
      try {
        await googleLogin(credential)
      } catch (failure) {
        setError(messageOf(failure))
        setBusy(false)
      }
    },
    [googleLogin],
  )

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 py-8">
      <div className="card-hero w-full max-w-sm space-y-5 p-7">
        <div className="glow pointer-events-none absolute -top-28 left-1/2 size-80 -translate-x-1/2" aria-hidden="true" />
        <div className="relative flex flex-col items-center gap-2 text-center">
          <Logo size={96} />
          <h1 className="mt-3 mb-1 text-ink">
            <Wordmark height={26} />
          </h1>
          <p className="text-sm text-muted">{step === 'start' ? 'Divida as despesas do grupo sem confusão.' : `Enviamos um código para ${email.trim()}.`}</p>
        </div>
        {notice ? <p className="relative rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-text">{notice}</p> : null}

        {step === 'start' ? (
          <div className="relative space-y-4">
            {googleClientId && !googleFailed ? (
              <>
                <GoogleButton clientId={googleClientId} onCredential={(credential) => void withGoogle(credential)} onFailure={() => setGoogleFailed(true)} />
                <div className="flex items-center gap-3 text-xs text-muted" aria-hidden="true">
                  <span className="h-px flex-1 bg-line" /> ou <span className="h-px flex-1 bg-line" />
                </div>
              </>
            ) : null}
            {googleFailed ? <p className="text-sm text-muted">Não deu para carregar o login do Google. Entre com o e-mail.</p> : null}
            <form onSubmit={(event) => void send(event)} className="space-y-3">
              <div>
                <label htmlFor="email" className="label">
                  E-mail
                </label>
                <div className="relative">
                  <Mail size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
                  <input
                    id="email"
                    className="field pl-10"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    inputMode="email"
                    enterKeyHint="go"
                    placeholder="voce@exemplo.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'entrar-error' : undefined}
                  />
                </div>
              </div>
              <button type="submit" className="btn-primary w-full" disabled={busy || !email.trim()}>
                {busy ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Aguarde...
                  </>
                ) : (
                  'Receber código por e-mail'
                )}
              </button>
            </form>
          </div>
        ) : (
          <div className="relative space-y-4">
            <CodeInput disabled={busy} resetKey={resetKey} onComplete={(code) => void verify(code)} />
            {busy ? (
              <p className="flex items-center justify-center gap-2 text-sm text-muted">
                <Loader2 size={16} className="animate-spin" /> Entrando...
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className="btn-ghost px-3 text-sm whitespace-nowrap"
                onClick={() => {
                  setStep('start')
                  setError(null)
                }}
              >
                <ArrowLeft size={16} /> Trocar e-mail
              </button>
              <button type="button" className="btn-ghost px-3 text-sm whitespace-nowrap" disabled={busy || resendIn > 0} onClick={() => void send()}>
                {resendIn > 0 ? `Reenviar em ${resendIn}s` : 'Reenviar código'}
              </button>
            </div>
          </div>
        )}

        {error ? (
          <p id="entrar-error" role="alert" className="relative text-sm text-negative">
            {error}
          </p>
        ) : null}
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
  )
}
