import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { copyText } from '../clipboard'
import { useToast } from '../toast'

type Props = {
  text: string
  label: string
  done: string
  withLabel?: boolean
}

export function CopyPixButton({ text, label, done, withLabel = false }: Props) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true)
      toast.show(done)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1600)
    } else {
      toast.show('Não consegui copiar. Copie manualmente.', { tone: 'error' })
    }
  }

  const Icon = copied ? Check : Copy
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-raised text-sm font-semibold hover:bg-overlay ${
        withLabel ? 'h-10 px-4' : 'size-10'
      } ${copied ? 'text-positive' : 'text-brand'}`}
      aria-label={label}
      title={label}
      onClick={() => void copy()}
    >
      <Icon size={18} />
      {withLabel ? <span>{copied ? 'Copiado' : label}</span> : null}
    </button>
  )
}
