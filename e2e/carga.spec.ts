import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { serializeBackup } from '../src/data/backup'
import { defaultSettings } from '../src/domain/factories'
import { testClient, testInvoice, testIssuer } from '../tests/helpers'

test('300 facturas: listado, ZIP completo y escritura fluida', async ({ page }) => {
  test.setTimeout(180_000)
  const client = testClient()
  const invoices = Array.from({ length: 300 }, (_, i) => testInvoice(
    Array.from({ length: 1 + (i % 40) }, (_, n): [string, number] => [`${i}-${n}`, 100 + n]),
    { number: String(i + 1).padStart(4, '0'), status: 'issued', issuer: testIssuer(), clientId: client.id, issuedAt: '2025-08-31T00:00:00.000Z' },
  ))
  const content = serializeBackup({ issuer: testIssuer(), settings: defaultSettings(), clients: [client], logos: [], invoices }, '')
  await page.goto('/#/ajustes')
  await page.locator('input[name=backup]').setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(content) })
  await page.getByRole('button', { name: 'Sustituir y restaurar' }).click()
  await expect(page.getByText('Copia restaurada: 300 facturas y 1 cliente')).toBeVisible()
  await page.goto('/#/facturas/2025/8')
  await page.getByLabel('Seleccionar todas').check()
  await expect(page.getByText('300 seleccionadas')).toBeVisible()
  const started = Date.now()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 150_000 }), page.getByRole('button', { name: 'Descargar seleccionadas' }).click(),
  ])
  const files = unzipSync(new Uint8Array(readFileSync(await download.path())))
  console.log(`ZIP de 300 facturas en ${((Date.now() - started) / 1000).toFixed(1)} s`)
  expect(Object.keys(files)).toHaveLength(300)

  await page.goto('/#/factura/nueva')
  const reference = page.getByLabel(/^Referencia del albarán/).first()
  await reference.click()
  const typing = Date.now()
  await page.keyboard.type('12345678901234567890')
  console.log(`20 pulsaciones en ${Date.now() - typing} ms`)
  await expect(reference).toHaveValue('12345678901234567890')
})
