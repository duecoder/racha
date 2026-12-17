import { useCallback } from 'react'
import { ApiFailure, api } from './api'
import { todayIso } from './format'
import { openSheet } from './router'
import { useToast } from './toast'

export function useInvite(): () => void {
  return useCallback(() => openSheet('/config'), [])
}

export async function shareInvite(url: string, groupName: string, toast: { show: (message: string, options?: { tone?: 'info' | 'error' }) => void }): Promise<void> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: groupName, text: `Entra no grupo ${groupName} no Racha:`, url })
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  await copyInvite(url, toast)
}

export async function copyInvite(url: string, toast: { show: (message: string, options?: { tone?: 'info' | 'error' }) => void }): Promise<void> {
  try {
    await navigator.clipboard.writeText(url)
    toast.show('Link de convite copiado')
  } catch {
    toast.show('Não deu para copiar o link', { tone: 'error' })
  }
}

function fileSlug(name: string): string {
  const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `racha-${slug || 'grupo'}`
}

export function useExport(groupName: string): () => Promise<void> {
  const toast = useToast()
  return useCallback(async () => {
    try {
      const blob = await api.exportBlob()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `${fileSlug(groupName)}-${todayIso()}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (error) {
      toast.show(error instanceof ApiFailure ? error.message : 'Não foi possível baixar os dados', { tone: 'error' })
    }
  }, [toast, groupName])
}
