import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { expect, test, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

/*
 * Importación de albaranes de principio a fin, con las tres fotos de prueba
 * (datos ficticios) y una copia repetida: lectura en el navegador, revisión,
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
const card = (name: string) => page.getByRole('article', { name, exact: true })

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

test('lee las fotos, marca lo dudoso y detecta la imagen repetida', async () => {
  await page.locator('nav.side__nav').getByText('Albaranes').click()
  await expect(page.getByRole('heading', { name: 'Importar albaranes' })).toBeVisible()
  await page.locator('#cliente-DISA').selectOption('c-disa')
  await page.locator('#cliente-SHELL').selectOption('c-shell')

  mkdirSync('e2e/salida', { recursive: true })
  copyFileSync(`${FIXTURES}/disa-la-aldea.png`, 'e2e/salida/copia-del-disa.png')
  await page.locator('input[type=file]').setInputFiles([
    `${FIXTURES}/disa-la-aldea.png`, `${FIXTURES}/shell-la-aldea.png`,
    `${FIXTURES}/disa-mal-fotografiado.png`, 'e2e/salida/copia-del-disa.png',
  ])
  await expect(page.locator('article.receipt')).toHaveCount(4, { timeout: 120_000 })
  await expect(page.locator('.drop--busy')).toHaveCount(0, { timeout: 120_000 })

  await expect(card('disa-la-aldea.png').locator('.field__hint strong')).toHaveText('La Aldea')
  await expect(card('shell-la-aldea.png').locator('.field__hint strong')).toHaveText('Shell La Aldea')
  await expect(card('disa-mal-fotografiado.png').getByText('Falta el total.')).toBeVisible()
  await expect(card('disa-mal-fotografiado.png').locator('input[id$="-total"]')).toHaveClass(/input--doubtful/)
  await expect(card('copia-del-disa.png').getByText('Es la misma imagen que «disa-la-aldea.png».')).toBeVisible()
  await page.screenshot({ path: 'e2e/salida/importar-revision.png', fullPage: true })
})

test('corrige a mano, descarta el duplicado y agrupa por estación', async () => {
  const bad = card('disa-mal-fotografiado.png')
  await bad.locator('input[aria-label="Importe 1"]').fill('69,24')
  await bad.locator('input[aria-label="Importe 1"]').blur()
  await bad.locator('input[id$="-total"]').fill('69,24')
  await bad.locator('input[id$="-total"]').blur()
  await expect(bad.getByText('Falta el total.')).toHaveCount(0)

  await card('copia-del-disa.png').getByRole('button', { name: 'Descartar' }).click()
  await page.locator('[role=dialog] button, [role=alertdialog] button, .dialog button').filter({ hasText: 'Descartar' }).click()
  await expect(page.locator('article.receipt')).toHaveCount(3)

  const rows = page.locator('.plans__table tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('La Aldea')
  await expect(rows.nth(0)).toContainText('129,31')
  await expect(rows.nth(1)).toContainText('Shell La Aldea')
  await expect(rows.nth(1)).toContainText('43,77')
  await expect(page.locator('.plans__table tfoot')).toContainText('Lote: 3 albaranes en 2 facturas')
  await expect(page.locator('.plans__table tfoot')).toContainText('173,08')
})

test('crea los borradores y descarga PDF y CSV', async () => {
  await page.getByRole('button', { name: 'Crear 2 borradores' }).click()
  await expect(page.getByRole('heading', { name: 'Borradores creados' })).toBeVisible()

  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Descargar resumen/ }).click()])
  const text = new TextDecoder().decode(await bytesOf(csv))
  expect(text).toContain('G-0001;30/11/2026;Cliente DISA (PRUEBA);DISA;La Aldea;104251;18/11/2026;;GASOLEO A;52,10;1,329;69,24;;;69,24')
  expect(text).toContain('TOTAL LOTE;2 facturas;;3 albaranes nuevos;;;173,08')

  const [zip] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar PDF (ZIP)' }).click()])
  const files = unzipSync(await bytesOf(zip))
  expect(Object.keys(files).sort()).toEqual(['Borrador_G-0001.pdf', 'Borrador_G-0002.pdf'])
  const aldea = await pdfText(files['Borrador_G-0001.pdf']!)
  expect(aldea).toContain('La Aldea')
  expect(aldea).toContain('ALBARÁN 104233')
  expect(aldea).toContain('ALBARÁN 104251')
  expect(aldea).toContain('129,31')
  const shell = await pdfText(files['Borrador_G-0002.pdf']!)
  expect(shell).toContain('Shell La Aldea')
  expect(shell).toContain('ALBARÁN S-55817')
})

test('volver a subir un albarán ya facturado se bloquea', async () => {
  await page.getByRole('button', { name: 'Importar otro lote' }).click()
  await page.locator('input[type=file]').setInputFiles([`${FIXTURES}/disa-la-aldea.png`])
  await expect(page.locator('article.receipt')).toHaveCount(1, { timeout: 60_000 })
  // Es la misma imagen de un albarán ya facturado: se marca y no entra en ninguna factura.
  await expect(page.getByText('Es la misma imagen que ya facturado (disa-la-aldea.png).')).toBeVisible()
  await expect(page.locator('.plans__table')).toHaveCount(0)
})
