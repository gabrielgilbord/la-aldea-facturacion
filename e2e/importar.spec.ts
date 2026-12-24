import AxeBuilder from '@axe-core/playwright'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { expect, test, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

/*
 * Importación de albaranes de principio a fin, con fotos de prueba (datos
 * ficticios), algunas con varios albaranes: lectura en el navegador, revisión,
 * corrección a mano, descarte del duplicado, borradores, PDF y CSV.
 */
test.describe.configure({ mode: 'serial' })
let page: Page
const problems: string[] = []
const FIXTURES = 'tests/fixtures/albaranes'

async function pdfText(bytes: Uint8Array): Promise<string> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  let text = ''
  for (let index = 1; index <= doc.numPages; index += 1) {
    const content = await (await doc.getPage(index)).getTextContent()
    text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
  }
  return text.replace(/\s+/g, ' ')
}
const bytesOf = async (download: Download) => new Uint8Array(readFileSync(await download.path()))
const cards = () => page.locator('article.receipt')
const card = (position: number) => page.getByRole('article', { name: `Albarán ${position}`, exact: true })

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  page = await context.newPage()
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()) })
  // Las imágenes no salen del navegador: cualquier petición a otro sitio es un fallo.
  page.on('request', (request) => {
    if (!/^(http:\/\/localhost:5180|blob:|data:)/.test(request.url())) problems.push(`Petición externa: ${request.url()}`)
  })
  await page.goto('/')
  await expect(page.locator('main h1')).toBeVisible()
})
test.afterAll(() => expect(problems).toEqual([]))

test('preparación: emisor, clientes e impuesto (IGIC 0 %)', async () => {
  // Emisor y clientes ficticios directamente en la base del navegador.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('gestor-facturacion', 2)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['config', 'clients'], 'readwrite')
    const now = new Date().toISOString()
    const client = (id: string, name: string) => ({
      id, name, taxId: 'B00000000', address: 'Calle Ficticia 1', postalCode: '35470', city: 'La Aldea',
      province: 'Las Palmas', country: '', email: '', phone: '', paymentTerms: '', usualReference: '',
      usualConcept: '', usualCenter: '', notes: '', favorite: false, createdAt: now, updatedAt: now,
    })
    tx.objectStore('clients').put(client('c-disa', 'Cliente DISA (PRUEBA)'))
    tx.objectStore('clients').put(client('c-shell', 'Cliente Shell (PRUEBA)'))
    tx.objectStore('config').put({
      name: 'Emisor (PRUEBA)', taxId: '00000000T', address: 'Calle Inventada 1', postalCode: '35470',
      city: 'La Aldea', province: 'Las Palmas', phone: '', email: '', logoId: 'marca-m-la-aldea',
      paymentText: '', thanksText: '', extraInfo: '',
    }, 'issuer')
    await new Promise((resolve) => { tx.oncomplete = resolve })
    db.close()
  })
  await page.goto('/#/ajustes')
  await page.reload()
  // El impuesto sale de la configuración, como lo pondría el usuario.
  await page.locator('#impuesto-modo').selectOption('percent')
  await page.locator('#impuesto-nombre').fill('IGIC')
  await page.locator('#impuesto-valor').fill('0')
  await page.getByRole('button', { name: 'Guardar impuesto' }).click()
  await page.waitForTimeout(300)
})

test('lee varios albaranes por foto y detecta la imagen repetida', async () => {
  await page.locator('nav.side__nav').getByText('Albaranes').click()
  await expect(page.getByRole('heading', { name: 'Importar albaranes' })).toBeVisible()
  await page.getByText('Cliente, serie e impuesto').click()
  await page.locator('#cliente-DISA').selectOption('c-disa')
  await page.locator('#cliente-SHELL').selectOption('c-shell')

  mkdirSync('e2e/salida', { recursive: true })
  copyFileSync(`${FIXTURES}/disa-la-aldea.png`, 'e2e/salida/copia-del-disa.png')
  await page.locator('input[type=file]').setInputFiles([
    `${FIXTURES}/cuatro-en-la-mesa.jpg`, `${FIXTURES}/tres-apilados.jpg`, `${FIXTURES}/disa-la-aldea.png`,
    `${FIXTURES}/disa-mal-fotografiado.png`, 'e2e/salida/copia-del-disa.png',
  ])
  await expect(cards()).toHaveCount(10, { timeout: 50_000 })
  await expect(page.locator('.drop--busy')).toHaveCount(0)

  const read = await cards().evaluateAll((items) => items.map((item) => [...item.querySelectorAll('input')].map((input) => input.value)))
  expect(read.slice(0, 4).sort()).toEqual([
    ['4101', 'Shell Gáldar', '16,80'], ['4102/4103', 'Tamaraceite', '68,85'], ['4107', 'Arucas', '12,00'], ['4110', 'Shell Agüimes', '1.031,15'],
  ])
  expect(read.slice(4, 8)).toEqual([
    ['4120', 'Tamaraceite', '14,40'], ['4121', 'Shell Gáldar', '15,35'], ['4122', 'Arucas', '14,25'], ['104233', 'LA ALDEA', '60,07'],
  ])
  await expect(card(10).getByText('Es la misma imagen que «disa-la-aldea.png».')).toBeVisible()
  await page.screenshot({ path: 'e2e/salida/importar-revision.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: 'e2e/salida/importar-movil.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map((item) => `${item.id}: ${item.nodes[0]?.html}`)).toEqual([])
})

test('cada albarán pide solo tres datos; se corrige, se quita y se añade a mano', async () => {
  for (const label of ['Nº de albarán', 'Tienda', 'Precio']) await expect(card(9).getByLabel(label, { exact: true })).toBeVisible()
  await expect(card(9).locator('input')).toHaveCount(3)
  const price = card(9).getByLabel('Precio', { exact: true })
  await price.fill('69,24')
  await price.blur()

  await card(10).getByRole('button', { name: 'Quitar el albarán 10' }).click()
  await page.locator('dialog').getByRole('button', { name: 'Quitar' }).click()
  await expect(cards()).toHaveCount(9)

  // Uno que el lector no hubiera visto se añade desde su foto.
  await page.getByRole('button', { name: 'Falta un albarán de esta foto' }).nth(1).click()
  await expect(cards()).toHaveCount(10)
  await expect(page.getByText('Falta corregir 1.')).toBeVisible()
  await card(8).getByLabel('Nº de albarán', { exact: true }).fill('4123')
  await card(8).getByLabel('Tienda', { exact: true }).fill('arucas')
  await card(8).getByLabel('Precio', { exact: true }).fill('5')
  await card(8).getByLabel('Precio', { exact: true }).blur()
  await expect(page.getByText('Todo listo.')).toBeVisible()

  await page.getByLabel('Mes de la factura').selectOption({ index: 1 })
  const rows = page.locator('.plans__table tbody tr')
  await expect(rows).toHaveCount(5)
  await expect(rows.filter({ hasText: 'ARUCAS' })).toContainText('31,25')
  await expect(rows.filter({ hasText: 'SHELL GÁLDAR' })).toContainText('32,15')
  await expect(page.locator('.plans__table tfoot')).toContainText('Lote: 10 albaranes en 5 facturas')
})

test('crea los borradores y descarga PDF y CSV', async () => {
  await page.getByRole('button', { name: 'Crear 5 borradores' }).click()
  await expect(page.getByRole('heading', { name: 'Borradores creados' })).toBeVisible()

  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Descargar resumen/ }).click()])
  const text = new TextDecoder().decode(await bytesOf(csv))
  expect(text).toContain('Cliente DISA (PRUEBA);TAMARACEITE;4102/4103;68,85')
  expect(text).toContain('Cliente Shell (PRUEBA);SHELL AGÜIMES;4110;1.031,15')

  const [zip] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar PDF (ZIP)' }).click()])
  const files = unzipSync(await bytesOf(zip))
  expect(Object.keys(files)).toHaveLength(5)
  const texts = await Promise.all(Object.values(files).map(pdfText))
  const arucas = texts.find((item) => item.includes('ARUCAS'))!
  for (const value of ['ALBARÁN 4107', 'ALBARÁN 4122', 'ALBARÁN 4123', '31,25']) expect(arucas).toContain(value)
})

test('volver a subir una foto ya facturada se bloquea', async () => {
  await page.getByRole('button', { name: 'Importar otro lote' }).click()
  await page.locator('input[type=file]').setInputFiles([`${FIXTURES}/disa-la-aldea.png`])
  await expect(cards()).toHaveCount(1, { timeout: 40_000 })
  await expect(page.getByText('Es la misma imagen que ya facturado (disa-la-aldea.png).')).toBeVisible()
  await expect(page.locator('.plans__table')).toHaveCount(0)
})
