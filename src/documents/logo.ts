import { newId } from '@/domain/ids'
import type { Logo } from '@/domain/types'

const MAX_SIDE = 900

/**
 * Normaliza el logotipo: fondo blanco, tamaño acotado y JPEG. Así el PDF pesa poco
 * y da igual que el original sea PNG, WebP o una foto enorme.
 */
export async function readLogo(file: File): Promise<Logo> {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen PNG, JPG o WebP.')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => {
      throw new Error('No se puede leer esa imagen. Prueba con un archivo PNG o JPG.')
    })
    // Un SVG sin medidas propias informa de un tamaño 0.
    const sourceWidth = image.naturalWidth || 600
    const sourceHeight = image.naturalHeight || 300
    const scale = Math.min(1, MAX_SIDE / Math.max(sourceWidth, sourceHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(sourceWidth * scale))
    canvas.height = Math.max(1, Math.round(sourceHeight * scale))
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { id: newId(), dataUrl: canvas.toDataURL('image/jpeg', 0.95), width: canvas.width, height: canvas.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}
