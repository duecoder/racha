import { PIX_KIND_LABEL, formatPixKey, normalizePixKey, pixCopyPaste } from '../../shared/pix'
import { formatBRL } from '../../shared/money'
import { CopyPixButton } from './CopyPixButton'

type Props = {
  name: string
  pix: string
  amount?: number
}

export function PixCard({ name, pix, amount }: Props) {
  const kind = normalizePixKey(pix)?.kind
  return (
    <div className="card bg-raised space-y-3 p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-muted">Chave Pix de {name}{kind ? ` · ${PIX_KIND_LABEL[kind]}` : ''}</p>
        <p className="mt-0.5 break-all text-[17px] font-semibold">{formatPixKey(pix)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <CopyPixButton withLabel text={pix} label="Copiar chave Pix" done="Chave Pix copiada" />
        {amount !== undefined && amount > 0 ? (
          <CopyPixButton
            withLabel
            text={pixCopyPaste({ key: pix, name, amount })}
            label={`Copia e cola de ${formatBRL(amount)}`}
            done={`Pix copia e cola de ${formatBRL(amount)} copiado`}
          />
        ) : null}
      </div>
    </div>
  )
}
