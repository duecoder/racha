import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiFailure } from '../api'
import { Sheet, useSheetClose } from '../components/Sheet'
import { groupPath, replaceRoute } from '../router'
import { useApp } from '../store'
import { useToast } from '../toast'

export function NovoGrupoSheet({ fallback }: { fallback: string }) {
  const { createGroup } = useApp()
  const toast = useToast()
  const { closing, close, onClosed } = useSheetClose(fallback)
  const [name, setName] = useState('')
  const [memberName, setMemberName] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const clean = name.trim()
    const mine = memberName.trim()
    if (!clean || !mine || busy) return
    setBusy(true)
    try {
      const group = await createGroup(clean, mine)
      replaceRoute(groupPath(group.id))
    } catch (error) {
      toast.show(error instanceof ApiFailure ? error.message : 'Não foi possível criar o grupo.', { tone: 'error' })
      setBusy(false)
    }
  }

  return (
    <Sheet title="Criar grupo" onClose={close} closing={closing} onClosed={onClosed}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <div>
          <label htmlFor="group-name" className="label">
            Nome do grupo
          </label>
          <input
            id="group-name"
            className="field"
            value={name}
            maxLength={40}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="Ex.: Viagem de julho"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="group-member-name" className="label">
            Seu nome no grupo
          </label>
          <input
            id="group-member-name"
            className="field"
            value={memberName}
            maxLength={40}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="Como o pessoal te chama"
            onChange={(event) => setMemberName(event.target.value)}
          />
        </div>
        <p className="text-xs text-muted">Você será o dono do grupo e poderá convidar as outras pessoas por link.</p>
        <button type="submit" className="btn-primary w-full" disabled={busy || !name.trim() || !memberName.trim()}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : null} Criar grupo
        </button>
      </form>
    </Sheet>
  )
}
