import { readSlips, SlipError, type SlipPhoto } from '@/domain/receipts/slip'

/**
 * Lectura de fotos con IA, para los albaranes escritos a mano. Hay dos lectores:
 * Claude (`claude.ts`), con la clave del usuario, y el servicio gratuito propio de
 * Cloudflare (`cloudflare/worker.ts`). Solo estos dos módulos envían algo fuera, y
 * solo si el usuario ha activado la lectura en este navegador.
 */
export interface AiAccess {
  key: string
  /** Dirección del servicio de Cloudflare; sin ella, la clave es de Claude. */
  url?: string
}

/** Fallo que afecta a todas las fotos (contraseña, límite, conexión): se deja de leer. */
export class AiError extends Error {
  override name = 'AiError'
}

/** Admite una clave de Claude o el enlace del lector de Cloudflare: su dirección, `/#` y la contraseña. */
export function parseAccess(text: string): AiAccess | null {
  const link = text.trim()
  if (/^sk-ant-[\w-]{20,}$/.test(link)) return { key: link }
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  const own = url.protocol === 'https:' && url.hostname.endsWith('.workers.dev')
  const local = url.protocol === 'http:' && url.hostname === 'localhost'
  const key = url.hash.slice(1)
  return (own || local) && key.length >= 16 ? { url: url.origin, key } : null
}

async function ask({ url, key }: AiAccess, init: RequestInit = {}, path = '/'): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url + path, {
      ...init, headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(90_000),
      credentials: 'omit', referrerPolicy: 'no-referrer',
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new SlipError('La IA ha tardado demasiado. Vuelve a subir la foto.')
    throw new AiError('No hay conexión con el lector de fotos. Comprueba internet y vuelve a subir las fotos que falten.')
  }
  if (response.status === 401) throw new AiError('El enlace de activación no es válido o ha cambiado. Ponlo de nuevo en «Lectura con IA».')
  if (response.status === 429) throw new AiError('Se ha gastado la lectura gratuita de hoy. Vuelve a estar disponible de madrugada; mientras, puedes escribir los datos a mano.')
  if (!response.ok) throw new SlipError('La IA no ha podido leer esta foto. Vuelve a subirla o rellénala a mano.')
  return response.json()
}

/** Comprueba la clave o el enlace sin gastar lectura. */
export async function checkAccess(access: AiAccess): Promise<void> {
  if (!access.url) return (await import('./claude')).checkKey(access.key)
  try {
    await ask(access)
  } catch (error) {
    throw error instanceof SlipError ? new AiError('El lector de fotos no responde. Inténtalo dentro de un rato.') : error
  }
}

/** Lee con Cloudflare una foto en JPEG (`data:`): entera, para localizar los albaranes, o el recorte de uno. Si la respuesta no vale, lo intenta otra vez. */
export async function readWithWorker(access: AiAccess, jpeg: string, step: 'localizar' | 'leer'): Promise<SlipPhoto> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { content } = await ask(access, { method: 'POST', body: jpeg }, step === 'localizar' ? '/localizar' : '/') as { content?: unknown }
      return readSlips(String(content))
    } catch (error) {
      if (attempt === 2 || !(error instanceof SlipError)) throw error
    }
  }
}
