import { LOCATE_PROMPT, LOCATE_SCHEMA, SLIP_PROMPT, SLIP_SCHEMA } from '../src/domain/receipts/slip-request'

/**
 * Recibe la foto de un albarán (o de varios) y devuelve lo que pone. Solo sirve
 * para eso: las instrucciones van fijas aquí y hace falta la contraseña. No
 * guarda ni registra nada.
 */
interface Env {
  AI: { run(model: string, input: unknown): Promise<unknown> }
  CLAVE?: string
}
interface Completion { choices?: { message?: { content?: unknown } }[]; response?: unknown }

const MODEL = '@cf/google/gemma-4-26b-a4b-it'
const ORIGINS = new Set(['https://gabrielgilbord.github.io', 'http://localhost:5180', 'http://localhost:5173'])
const MAX_LENGTH = 6_000_000

async function sameText(a: string, b: string): Promise<boolean> {
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  const [one, other] = await Promise.all([digest(a), digest(b)])
  return one.reduce((difference, byte, index) => difference | (byte ^ other[index]!), 0) === 0
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin') ?? ''
    const headers: Record<string, string> = { vary: 'Origin', 'cache-control': 'no-store' }
    if (ORIGINS.has(origin)) {
      headers['access-control-allow-origin'] = origin
      headers['access-control-allow-headers'] = 'authorization, content-type'
      headers['access-control-allow-methods'] = 'GET, POST'
      headers['access-control-max-age'] = '86400'
    }
    const reply = (status: number, body: unknown) => Response.json(body, { status, headers })

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const key = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '')
    if (!env.CLAVE || !(await sameText(key, env.CLAVE))) return reply(401, { error: 'clave' })
    if (request.method === 'GET') return reply(200, { ok: true })
    if (request.method !== 'POST') return reply(405, { error: 'metodo' })

    const image = await request.text()
    if (!image.startsWith('data:image/jpeg;base64,') || image.length > MAX_LENGTH) return reply(400, { error: 'foto' })
    // `/localizar` es la primera pasada, más corta; `/` lee un albarán con sus líneas.
    const locate = new URL(request.url).pathname === '/localizar'
    try {
      const result = await env.AI.run(MODEL, {
        messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: image } }, { type: 'text', text: locate ? LOCATE_PROMPT : SLIP_PROMPT }] }],
        max_tokens: 4000,
        temperature: 0,
        chat_template_kwargs: { enable_thinking: false },
        response_format: { type: 'json_schema', json_schema: { name: 'albaranes', schema: locate ? LOCATE_SCHEMA : SLIP_SCHEMA, strict: true } },
      }) as Completion
      const content = result.choices?.[0]?.message?.content ?? result.response
      return reply(200, { content: typeof content === 'string' ? content : JSON.stringify(content ?? null) })
    } catch (error) {
      // 3036 y 4006: se ha gastado el uso gratuito del día.
      const spent = /\b(3036|4006)\b|neurons|daily free/i.test(String(error))
      return reply(spent ? 429 : 502, { error: spent ? 'limite' : 'ia' })
    }
  },
}
