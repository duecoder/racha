import { LIMITS } from '../shared/contract'

const SIZES = [128, 96, 72, 56]
const QUALITIES = [0.85, 0.72, 0.6, 0.5]

export class ImageError extends Error {}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new ImageError('Não consegui ler essa imagem. Tente outra foto.')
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
