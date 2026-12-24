import Anthropic from '@anthropic-ai/sdk'
import { readSlips, SlipError, type SlipPhoto } from '@/domain/receipts/slip'
import { SLIP_PROMPT, SLIP_SCHEMA } from '@/domain/receipts/slip-request'
import { AiError } from './ai'

/** Lectura con Claude, con la clave del propio usuario. Lee la foto entera de una vez. */
const MODEL = 'claude-opus-5-6'

const client = (key: string) => new Anthropic({
  // La clave no sale de su navegador salvo hacia Anthropic.
  apiKey: key, dangerouslyAllowBrowser: true, timeout: 180_000, maxRetries: 2,
})

function explain(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError) return new AiError('La clave de Claude no es válida o se ha anulado. Ponla de nuevo en «Lectura con IA».')
  if (error instanceof Anthropic.PermissionDeniedError || error instanceof Anthropic.NotFoundError) {
    return new AiError('La clave de Claude no tiene permiso para leer fotos. Revísala en platform.claude.com.')
  }
  if (error instanceof Anthropic.RateLimitError) return new AiError('Se ha llegado al límite de uso de Claude. Espera un minuto y vuelve a subir las fotos que falten.')
  if (error instanceof Anthropic.APIConnectionError) return new AiError('No hay conexión con Claude. Comprueba internet y vuelve a subir las fotos que falten.')
  if (error instanceof Anthropic.APIError) {
    return new AiError(/credit balance|billing/i.test(error.message)
      ? 'No queda saldo de API en la cuenta de Claude. Revísalo en platform.claude.com; mientras, puedes escribir los datos a mano.'
      : 'Claude no ha podido leer la foto. Espera un poco y vuelve a intentarlo.')
  }
  return error
}

/** Comprueba la clave sin gastar: solo consulta el modelo. */
export async function checkKey(key: string): Promise<void> {
  try {
    await client(key).models.retrieve(MODEL)
  } catch (error) {
    throw explain(error)
  }
}

/** Tamaño al que Claude ve la imagen: enviándola así, las posiciones que devuelve coinciden. */
export function sizeForClaude(width: number, height: number): [number, number] {
  const tiles = (value: number) => Math.ceil(value / 28)
  const fits = (w: number, h: number) => tiles(w) * 28 <= 2576 && tiles(h) * 28 <= 2576 && tiles(w) * tiles(h) <= 4784
  if (fits(width, height)) return [width, height]
  let low = 0
  let high = 1
  for (let step = 0; step < 30; step += 1) {
    const scale = (low + high) / 2
    if (fits(Math.round(width * scale), Math.round(height * scale))) low = scale
    else high = scale
  }
  return [Math.max(1, Math.round(width * low)), Math.max(1, Math.round(height * low))]
}

/** Claude sitúa mejor en píxeles; fuera de aquí las posiciones van siempre de 0 a 1000. */
const PROMPT = SLIP_PROMPT.replace(/^- box: .*$/m, '- box: el rectángulo del papel de ese albarán, en píxeles de la imagen.')

/** Lee los albaranes de una foto JPEG (`data:`), ya al tamaño de `sizeForClaude`. */
export async function readWithClaude(key: string, jpeg: string, width: number, height: number): Promise<SlipPhoto> {
  let response: Anthropic.Beta.BetaMessage
  try {
    response = await client(key).beta.messages.create({
      model: MODEL,
      max_tokens: 16_000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SLIP_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.slice(jpeg.indexOf(',') + 1) } },
          { type: 'text', text: PROMPT },
        ],
      }],
    })
  } catch (error) {
    throw explain(error)
  }
  if (response.stop_reason !== 'end_turn') throw new SlipError('Claude no ha podido leer esta foto. Vuelve a subirla o rellénala a mano.')
  const { slips, cutOff } = readSlips(response.content.map((block) => (block.type === 'text' ? block.text : '')).join(''))
  const across = (value: number) => (value / width) * 1000
  const down = (value: number) => (value / height) * 1000
  return { cutOff, slips: slips.map((slip) => ({ ...slip, box: { x0: across(slip.box.x0), y0: down(slip.box.y0), x1: across(slip.box.x1), y1: down(slip.box.y1) } })) }
}
