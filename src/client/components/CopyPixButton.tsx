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
      toast.show('Não foi possível copiar. Copie manualmente.', { tone: 'error' })
    }
  }

  const Icon = copied ? Check : Copy
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center gap-2 text-sm font-semibold ${
        withLabel ? 'h-10 justify-start' : 'size-10 justify-center rounded-full bg-raised hover:bg-overlay'
      } ${copied ? 'text-positive' : withLabel ? 'text-brand hover:text-brand-dark' : 'text-brand'}`}
      aria-label={label}
      title={label}
      onClick={() => void copy()}
    >
      <Icon size={18} />
      {withLabel ? <span>{copied ? 'Copiado' : label}</span> : null}
    </button>
  )
}
