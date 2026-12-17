import { useState } from 'react'
import type { FormEvent } from 'react'
import { LIMITS } from '../../shared/contract'
import { ApiFailure, api } from '../api'
import { Sheet, useSheetClose } from '../components/Sheet'
import { useApp } from '../store'
import { useToast } from '../toast'

export function FeedbackSheet({ fallback }: { fallback: string }) {
  const { account } = useApp()
  const toast = useToast()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const clean = message.trim()
  const valid = clean.length >= LIMITS.feedbackMin

  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !valid) return
    setBusy(true)
    try {
      await api.sendFeedback(clean)
      toast.show('Valeu! Recebemos sua mensagem.')
      close()
    } catch (error) {
      toast.show(error instanceof ApiFailure ? error.message : 'Não foi possível enviar agora.', { tone: 'error' })
      setBusy(false)
    }
  }

  const footer = (
    <button type="submit" form="feedback-form" className="btn-primary w-full" disabled={busy || !valid}>
      {busy ? 'Enviando...' : 'Enviar'}
    </button>
  )

  return (
    <Sheet title="Enviar feedback" onClose={close} closing={closing} onClosed={onClosed} footer={footer}>
      <form id="feedback-form" onSubmit={(event) => void send(event)} className="space-y-2">
        <label htmlFor="feedback-message" className="label">
          Sugestão, reclamação ou elogio
        </label>
        <textarea
          id="feedback-message"
          className="field min-h-40 w-full resize-y py-3"
          value={message}
          maxLength={LIMITS.feedbackMax}
          placeholder="Conta pra gente o que achou ou o que poderia melhorar"
          onChange={(event) => setMessage(event.target.value)}
        />
        <p className="px-1 text-xs text-muted">
          {account ? `Vai junto o e-mail da sua conta (${account.email}) para a gente poder te responder.` : 'Vai junto o e-mail da sua conta.'}
        </p>
      </form>
    </Sheet>
  )
}
