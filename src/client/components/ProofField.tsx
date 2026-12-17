import { Paperclip, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { ImageError, toReceipt } from '../image'
import { useToast } from '../toast'

type Props = {
  entryId: string | null
  hasProof: boolean
  proof: string | null | undefined
  onProof: (value: string | null | undefined) => void
  disabled?: boolean
}

export function ProofField({ entryId, hasProof, proof, onProof, disabled = false }: Props) {
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [stored, setStored] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!entryId || !hasProof) return undefined
    let active = true
    api
      .getReceipt(entryId)
      .then((image) => {
        if (active) setStored(image)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [entryId, hasProof])

  const image = proof === undefined ? stored : proof

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      onProof(await toReceipt(file))
    } catch (error) {
      toast.show(error instanceof ImageError ? error.message : 'Não foi possível anexar o comprovante.', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <span className="label">Comprovante (opcional)</span>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          void pick(file)
        }}
      />
      {image ? (
        <div className="space-y-2">
          <img src={image} alt="Comprovante do acerto" className="max-h-72 w-full rounded-xl bg-raised object-contain" />
          {disabled ? null : (
            <div className="flex gap-2">
              <button type="button" className="btn-soft" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Paperclip size={18} /> Trocar
              </button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => onProof(null)}>
                <Trash2 size={18} /> Remover
              </button>
            </div>
          )}
        </div>
      ) : disabled ? (
        <p className="px-1 text-sm text-muted">Sem comprovante.</p>
      ) : (
        <button type="button" className="btn-soft" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Paperclip size={18} /> {busy ? 'Anexando…' : 'Anexar comprovante'}
        </button>
      )}
    </div>
  )
}
