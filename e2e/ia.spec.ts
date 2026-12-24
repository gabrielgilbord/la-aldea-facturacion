import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Route } from '@playwright/test'

/*
 * Lectura con IA con los dos servicios simulados: nada sale de este equipo. La foto es
 * la de prueba y las respuestas, inventadas.
 */
const KEY = 'prueba-0123456789abcdef'
const SERVICE = 'https://lector.prueba.workers.dev'
const LINK = `${SERVICE}/#${KEY}`
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' }
const slip = (number: string, store: string, amount: string, total: string, box: number[]) => ({
  number, store, total, unsure: [], lines: [{ quantity: '4', concept: 'Anís', price: '3,15', amount }, { quantity: '2', concept: 'Coco', price: '3,15', amount: '6,30' }],
  box: { x0: box[0], y0: box[1], x1: box[2], y1: box[3] },
})
const PHOTO = {
  cutOff: 2,
  slips: [
    slip('M 000901', 'Shell Telde', '12,60', '18,90', [40, 40, 470, 330]),
    slip('M 000902', 'Arucas', '14,00', '20,30', [530, 50, 960, 370]),
    slip('M 000903', 'Shell Telde', '12,60', '', [50, 520, 480, 790]),
  ],
}

async function mock(page: Page, reply: (route: Route) => Promise<void>) {
  await page.route(`${SERVICE}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if ((await request.allHeaders()).authorization !== `Bearer ${KEY}`) return route.fulfill({ status: 401, headers: CORS, json: { error: 'clave' } })
    return request.method() === 'GET' ? route.fulfill({ headers: CORS, json: { ok: true } }) : reply(route)
  })
}

test('con Cloudflare: activa, lee la foto, avisa de las cuentas y guarda el acceso solo aquí', async ({ page }) => {
  const sent: string[] = []
  // Primero la foto entera y después un recorte por albarán.
  await mock(page, async (route) => {
    sent.push(route.request().postData()!)
    const content = sent.length === 1 ? PHOTO : { slips: [PHOTO.slips[sent.length - 2]], cutOff: 0 }
    await route.fulfill({ headers: CORS, json: { content: JSON.stringify(content) } })
  })
  await page.goto('/#/importar')
  await expect(page.getByText('Sin IA solo se leen albaranes impresos')).toBeVisible()
  await page.screenshot({ path: 'e2e/salida/ia-sin-clave.png', fullPage: true })
  const key = page.getByLabel('Clave de Claude')
  await key.fill('hola')
  await page.getByRole('button', { name: 'Activar la lectura con IA' }).click()
  await expect(page.getByRole('alert')).toContainText('sk-ant-')
  await key.fill(`${SERVICE}/#otra-0123456789abcdef`)
  await page.getByRole('button', { name: 'Activar la lectura con IA' }).click()
  await expect(page.getByRole('alert')).toContainText('no es válido')
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map((item) => `${item.id}: ${item.nodes[0]?.html}`)).toEqual([])
  await key.fill(LINK)
  await page.getByRole('button', { name: 'Activar la lectura con IA' }).click()
  await expect(page.getByText('Las fotos se envían a tu lector de Cloudflare')).toBeVisible()

  await page.locator('input[type=file]').setInputFiles(['tests/fixtures/albaranes/cuatro-en-la-mesa.jpg'])
  await expect(page.locator('article.receipt')).toHaveCount(3)
  await expect(page.getByText('Encontrados 3 albaranes. Otros 2 salen cortados y no se han incluido')).toBeVisible()
  const values = await page.locator('article.receipt').evaluateAll((items) => items.map((item) => [...item.querySelectorAll('input')].map((input) => input.value)))
  expect(values).toEqual([['M 000901', 'Shell Telde', '18,90'], ['M 000902', 'Arucas', '20,30'], ['M 000903', 'Shell Telde', '18,90']])
  await expect(page.getByText(/Anís: 4 × 3,15\s€ son 12,60\s€, y se lee 14,00\s€\./)).toBeVisible()
  await expect(page.getByText('No lleva total escrito: es la suma de sus líneas.')).toBeVisible()
  await expect(page.getByText('Todo listo.')).toBeVisible()
  expect(sent).toHaveLength(4)
  expect(sent.every((body) => body.startsWith('data:image/jpeg;base64,'))).toBe(true)

  // El acceso sigue tras recargar y no aparece en la copia de seguridad.
  await page.reload()
  await expect(page.getByText('Las fotos se envían a tu lector de Cloudflare')).toBeVisible()
  await page.goto('/#/ajustes')
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Descargar copia/ }).click()])
  const { readFileSync } = await import('node:fs')
  expect(readFileSync(await backup.path(), 'utf8')).not.toContain(KEY)
})

test('con Cloudflare: gastado el límite diario lo explica y no deja albaranes a medias', async ({ page }) => {
  await mock(page, (route) => route.fulfill({ status: 429, headers: CORS, json: { error: 'limite' } }))
  await page.goto('/#/importar')
  await page.getByLabel('Clave de Claude').fill(LINK)
  await page.getByRole('button', { name: 'Activar la lectura con IA' }).click()
  await expect(page.getByText('Las fotos se envían a tu lector de Cloudflare')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(['tests/fixtures/albaranes/tres-apilados.jpg'])
  await expect(page.getByText('Se ha gastado la lectura gratuita de hoy.')).toBeVisible()
  await expect(page.locator('article.receipt')).toHaveCount(0)
})

const CLAUDE_KEY = `sk-ant-${'prueba'.repeat(5)}`
const CLAUDE_CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization' }
async function mockClaude(page: Page, reply: (route: Route) => Promise<void>) {
  await page.route('https://api.anthropic.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: CLAUDE_CORS })
    if ((await request.allHeaders()).authorization !== `Bearer ${CLAUDE_KEY}`) {
      return route.fulfill({ status: 401, headers: CLAUDE_CORS, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid' } } })
    }
    return request.url().includes('/v1/models/') ? route.fulfill({ headers: CLAUDE_CORS, json: { id: 'x', type: 'model' } }) : reply(route)
  })
}
async function activate(page: Page, key: string) {
  await page.getByLabel('Clave de Claude').fill(key)
  await page.getByRole('button', { name: 'Activar la lectura con IA' }).click()
}

test('con Claude: una sola petición por foto y la clave solo aquí', async ({ page }) => {
  const sent: Record<string, any>[] = []
  await mockClaude(page, async (route) => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ headers: CLAUDE_CORS, json: { id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(PHOTO) }], usage: { input_tokens: 1, output_tokens: 1 } } })
  })
  await page.goto('/#/importar')
  await activate(page, `sk-ant-${'mala'.repeat(8)}`)
  await expect(page.getByRole('alert')).toContainText('no es válida')
  await activate(page, CLAUDE_KEY)
  await expect(page.getByText('Las fotos se envían a Claude')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(['tests/fixtures/albaranes/cuatro-en-la-mesa.jpg'])
  await expect(page.locator('article.receipt')).toHaveCount(3)
  const values = await page.locator('article.receipt').evaluateAll((items) => items.map((item) => [...item.querySelectorAll('input')].map((input) => input.value)))
  expect(values).toEqual([['M 000901', 'Shell Telde', '18,90'], ['M 000902', 'Arucas', '20,30'], ['M 000903', 'Shell Telde', '18,90']])
  await expect(page.getByText('No lleva total escrito: es la suma de sus líneas.')).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.model).toBe('claude-opus-5-6')
  expect(sent[0]!.messages[0].content[0].source.media_type).toBe('image/jpeg')
  await page.goto('/#/ajustes')
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Descargar copia/ }).click()])
  const { readFileSync } = await import('node:fs')
  expect(readFileSync(await backup.path(), 'utf8')).not.toContain('sk-ant-')
})

test('con Claude: sin saldo lo explica y no deja albaranes a medias', async ({ page }) => {
  await mockClaude(page, (route) => route.fulfill({ status: 400, headers: CLAUDE_CORS, json: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } } }))
  await page.goto('/#/importar')
  await activate(page, CLAUDE_KEY)
  await expect(page.getByText('Las fotos se envían a Claude')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(['tests/fixtures/albaranes/tres-apilados.jpg'])
  await expect(page.getByText('No queda saldo de API')).toBeVisible()
  await expect(page.locator('article.receipt')).toHaveCount(0)
})
