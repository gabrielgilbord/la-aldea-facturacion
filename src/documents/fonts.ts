import boldUrl from '@expo-google-fonts/arimo/700Bold/Arimo_700Bold.ttf?url'
import regularUrl from '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url'
import type { DocumentFonts } from './render'

async function toBase64(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('No se ha podido cargar la tipografía del documento. Recarga la página.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  }
  return btoa(binary)
}

let fonts: Promise<DocumentFonts> | null = null

export function loadFonts(): Promise<DocumentFonts> {
  fonts ??= Promise.all([toBase64(regularUrl), toBase64(boldUrl)])
    .then(([regular, bold]) => ({ regular, bold }))
    .catch((error) => {
      fonts = null
      throw error
    })
  return fonts
}
