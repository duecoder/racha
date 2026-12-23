import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Avatar } from './Avatar'

type Props = { name: string; size: number; src?: string | null; online?: boolean }

function fullSize(src: string): string {
  return src.startsWith('/api/avatars/') ? `${src}&full=1` : src
}

function PhotoViewer({ name, src, onClose }: { name: string; src: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onCloseRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      origin?.focus({ preventScroll: true })
    }
  }, [])

  return createPortal(
    <div className="toast fixed inset-0 z-[58] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={`Foto de ${name}`} onClick={onClose}>
      <div className="flex items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+8px)] pb-2">
        <p className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</p>
        <button ref={closeRef} type="button" className="icon-btn hover:bg-white/10" aria-label="Fechar foto" onClick={onClose}>
          <X size={22} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center pb-[calc(env(safe-area-inset-bottom)+56px)]">
        <div className="relative aspect-square w-full max-w-[min(100vw,75vh)]">
          <img src={src} alt="" className="absolute inset-0 size-full object-cover" draggable={false} />
          <img src={fullSize(src)} alt={`Foto de ${name}`} className={`absolute inset-0 size-full object-cover ${loaded ? '' : 'opacity-0'}`} draggable={false} onLoad={() => setLoaded(true)} />
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function PhotoAvatar({ name, size, src, online }: Props) {
  const [open, setOpen] = useState(false)
  if (!src) return <Avatar name={name} size={size} online={online} />
  return (
    <>
      <button type="button" className="rounded-full" aria-label={`Ver foto de ${name}`} onClick={() => setOpen(true)}>
        <Avatar name={name} src={fullSize(src)} size={size} online={online} />
      </button>
      {open ? <PhotoViewer name={name} src={src} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
