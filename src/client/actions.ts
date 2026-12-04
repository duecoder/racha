import { useCallback } from 'react'
import { ApiFailure, api } from './api'
import { todayIso } from './format'
import { useApp } from './store'
import { useToast } from './toast'

export function useInvite(): () => Promise<void> {
  const { accessKey, state } = useApp()
  const toast = useToast()
  return useCallback(async () => {
    const url = `${window.location.origin}${window.location.pathname}#k=${encodeURIComponent(accessKey)}`
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: state?.groupName ?? 'Racha', text: 'Entra no nosso Racha:', url })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.show('Link de convite copiado')
    } catch {
      toast.show('Não deu para copiar o link', { tone: 'error' })
    }
  }, [accessKey, state?.groupName, toast])
}

export function useExport(): () => Promise<void> {
  const toast = useToast()
  return useCallback(async () => {
    try {
      const blob = await api.exportBlob()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `racha-${todayIso()}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (error) {
      toast.show(error instanceof ApiFailure ? error.message : 'Não consegui baixar os dados', { tone: 'error' })
    }
  }, [toast])
}
