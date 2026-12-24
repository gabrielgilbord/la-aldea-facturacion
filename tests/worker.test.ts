// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import worker from '../cloudflare/worker'

const CLAVE = 'clave-de-prueba-0123456789'
const PHOTO = 'data:image/jpeg;base64,AAAA'
const call = (init: RequestInit = {}, run = vi.fn(async (): Promise<unknown> => ({ choices: [{ message: { content: '{"slips":[]}' } }] })), clave: string | undefined = CLAVE) =>
  worker.fetch(new Request('https://lector.prueba.workers.dev/', { headers: { authorization: `Bearer ${CLAVE}`, origin: 'http://localhost:5180' }, ...init }), { AI: { run }, CLAVE: clave })

describe('servicio de Cloudflare', () => {
  it('sin la contraseña correcta no gasta IA', async () => {
    const run = vi.fn()
    for (const authorization of ['', 'Bearer otra', `Bearer ${CLAVE}x`]) {
      expect((await call({ method: 'POST', body: PHOTO, headers: { authorization } }, run)).status).toBe(401)
    }
    // Recién publicado y todavía sin contraseña, tampoco.
    expect((await worker.fetch(new Request('https://x.workers.dev/', { headers: { authorization: 'Bearer ' } }), { AI: { run } })).status).toBe(401)
    expect(run).not.toHaveBeenCalled()
  })

  it('devuelve lo leído y solo abre la puerta a la aplicación', async () => {
    const response = await call({ method: 'POST', body: PHOTO })
    expect(await response.json()).toEqual({ content: '{"slips":[]}' })
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:5180')
    const foreign = await call({ headers: { authorization: `Bearer ${CLAVE}`, origin: 'https://ejemplo.com' } })
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('rechaza lo que no es una foto', async () => {
    const run = vi.fn()
    expect((await call({ method: 'POST', body: 'hola' }, run)).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it('distingue el límite diario de otros fallos', async () => {
    const failing = (message: string) => vi.fn(async (): Promise<unknown> => { throw new Error(message) })
    expect((await call({ method: 'POST', body: PHOTO }, failing('4006: you have used up your daily free allocation of 10,000 neurons'))).status).toBe(429)
    expect((await call({ method: 'POST', body: PHOTO }, failing('5007: No such model'))).status).toBe(502)
  })
})
