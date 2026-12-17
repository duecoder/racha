import { LIMITS } from '../shared/contract'

const SIZES = [128, 96, 72, 56]
const QUALITIES = [0.85, 0.72, 0.6, 0.5]

export class ImageError extends Error {}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new ImageError('Não foi possível ler essa imagem. Tente outra foto.')
  }
}

const RECEIPT_SIDES = [1600, 1280, 1000, 800]
const RECEIPT_QUALITIES = [0.72, 0.6, 0.5]

export async function toReceipt(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new ImageError('Escolha um arquivo de imagem.')
  const bitmap = await decode(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new ImageError('Seu navegador não conseguiu processar a imagem.')
    const longest = Math.max(bitmap.width, bitmap.height)
    for (const side of RECEIPT_SIDES) {
      const scale = Math.min(1, side / longest)
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of RECEIPT_QUALITIES) {
        const url = canvas.toDataURL('image/jpeg', quality)
        if (url.length <= LIMITS.receiptMaxChars - 100) return url
      }
    }
    throw new ImageError('A imagem ficou grande demais. Tente outra foto.')
  } finally {
    bitmap.close()
  }
}

export async function toAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new ImageError('Escolha um arquivo de imagem.')
  const bitmap = await decode(file)
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const sx = (bitmap.width - side) / 2
    const sy = (bitmap.height - side) / 2
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new ImageError('Seu navegador não conseguiu processar a imagem.')
    for (const size of SIZES) {
      canvas.width = size
      canvas.height = size
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, size, size)
      context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size)
      for (const quality of QUALITIES) {
        const url = canvas.toDataURL('image/jpeg', quality)
        if (url.length <= LIMITS.avatarMaxChars - 100) return url
      }
    }
    throw new ImageError('A imagem ficou grande demais. Tente outra foto.')
  } finally {
    bitmap.close()
  }
}
