import { readFileSync } from 'node:fs'
import { expect, test, type Download, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

// Los escenarios comparten navegador y datos, como en una jornada de trabajo real.
test.describe.configure({ mode: 'serial' })
let page: Page
const problems: string[] = []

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
const shot = (name: string) => page.screenshot({ path: `e2e/salida/${name}.png` })
const toast = (text: string | RegExp) => expect(page.locator('.toast').filter({ hasText: text }).last()).toBeVisible()
const total = () => page.locator('.bar__total strong')
const refs = () => page.getByLabel(/^Referencia del albarán/)
const amounts = () => page.getByLabel(/^Importe del albarán/)

/** Solo teclado: referencia, Intro, importe, Intro. */
async function typeLines(lines: [string, string][]) {
  await refs().first().click()
  for (const [index, [ref, amount]] of lines.entries()) {
    await page.keyboard.type(ref)
    await page.keyboard.press('Enter')
    await page.keyboard.type(amount)
    if (index < lines.length - 1) await page.keyboard.press('Enter')
  }
}
async function finish() {
  await page.getByRole('button', { name: 'Finalizar', exact: true }).click()
  await page.getByRole('button', { name: 'Finalizar factura' }).click()
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  page = await context.newPage()
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) problems.push(message.text()) })
  page.on('request', (request) => {
    if (!/^(http:\/\/localhost:5180|blob:|data:)/.test(request.url())) problems.push(`Petición externa: ${request.url()}`)
  })
  await page.goto('/')
  // Estas pruebas recorren la aplicación general desde cero: se quitan los
  // datos fijos de M La Aldea que trae de serie (ver tests/business.test.ts).
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('gestor-facturacion')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['config', 'clients'], 'readwrite')
    const config = tx.objectStore('config')
    const settings = await new Promise<any>((resolve) => { const request = config.get('settings'); request.onsuccess = () => resolve(request.result) })
    settings.series = settings.series.map((item: any) => item.id === 'general' ? { ...item, padding: 4, start: 1 } : item)
    settings.defaultTax = { mode: 'pending', label: 'IMPUESTO SOBRE LAS VENTAS', rate: null, amount: null, includeCharges: false }
    settings.fuelImport = { clientIds: { DISA: null, SHELL: null }, seriesId: 'gasolineras' }
    settings.defaultClientId = null
    config.put(settings, 'settings')
    config.delete('issuer')
    tx.objectStore('clients').clear()
    await new Promise((resolve) => { tx.oncomplete = resolve })
    db.close()
  })
  await page.reload()
})
test.afterAll(() => expect(problems).toEqual([]))

test('estado inicial vacío y datos del emisor', async () => {
  await expect(page.getByRole('heading', { name: 'Tu primera factura, en tres pasos' })).toBeVisible()
  await shot('01-inicio-vacio')
  await page.getByRole('link', { name: 'Empezar con mis datos' }).click()
  await page.getByLabel('Nombre o razón social').fill('Emisor Ficticio')
  await page.getByLabel('NIF/CIF').fill('00000000T')
  await page.getByLabel('Instrucciones de pago').fill('Pago por transferencia (texto de prueba).')
  await page.locator('input[name=logo]').setInputFiles('e2e/logo-prueba.png')
  await expect(page.getByAltText('Logotipo actual')).toBeVisible()
  await page.getByRole('button', { name: 'Guardar tus datos' }).click()
  await toast('Datos guardados')
  await page.getByLabel('Número inicial').first().fill('520')
  await page.getByRole('button', { name: 'Guardar numeración' }).click()
  await toast('La próxima factura será la 0520')
  await shot('02-ajustes')
})

test('1-2. crear un cliente desde la factura y queda seleccionado', async () => {
  await page.getByRole('link', { name: 'Nueva factura' }).first().click()
  await page.getByRole('combobox', { name: 'Cliente' }).fill('Cliente Prueba Uno')
  await page.keyboard.press('Enter')
  await page.getByLabel('NIF/CIF').fill('B00000001')
  await page.getByLabel('Condiciones de pago').last().fill('Pago mensual')
  await page.getByLabel('Referencia habitual').fill('TIENDA NORTE')
  await page.getByLabel('Concepto habitual').fill('GRUPO / MARCA')
  await page.getByLabel('Centro habitual').fill('NORTE')
  await page.getByRole('button', { name: 'Crear cliente' }).click()
  await expect(page.getByRole('combobox', { name: 'Cliente' })).toHaveValue('Cliente Prueba Uno')
  await expect(page.getByLabel(/^Condiciones de pago/)).toHaveValue('Pago mensual')
  await expect(page.getByLabel('Número de factura')).toHaveValue('0520')
})

test('3, 5, 13. un albarán, total automático y finalizar exige decidir el impuesto', async () => {
  await page.getByLabel('Fecha').fill('2025-08-31')
  await typeLines([['761/762', '152,40']])
  await expect(total()).toHaveText('152,40 €')
  await page.getByRole('button', { name: 'Finalizar', exact: true }).click()
  await expect(page.getByText('Elige cómo se aplica el impuesto').first()).toBeVisible()
  await expect(page.locator('#impuesto-modo')).toBeFocused()
  await page.locator('#impuesto-modo').selectOption('amount')
  await page.locator('#impuesto-valor').fill('0')
  await page.getByRole('button', { name: 'Usar este impuesto en las próximas facturas' }).click()
  await finish()
  await toast('Factura 0520 finalizada')
  await expect(page.getByRole('heading', { name: 'Factura 0520' })).toBeVisible()
  await expect(page.locator('canvas')).toHaveCount(1)
})

test('17. el PDF individual corresponde a la factura', async () => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar PDF' }).click()])
  expect(download.suggestedFilename()).toBe('Factura_0520.pdf')
  const text = await pdfText(await bytesOf(download))
  for (const value of ['FACTURA N.º 0520', '31/08/2025', 'Cliente Prueba Uno', 'TIENDA NORTE', 'ALBARÁN 761/762', '152,40 €', 'NORTE']) expect(text).toContain(value)
  expect(text).not.toContain('BORRADOR')
})

test('4, 7, 10, 12. varias seguidas para el mismo cliente, solo con teclado', async () => {
  await page.getByRole('link', { name: 'Nueva factura para este cliente' }).click()
  await expect(page.getByLabel('Número de factura')).toHaveValue('0521')
  await expect(page.getByLabel('Fecha')).toHaveValue('2025-08-31')
  await typeLines([['Albarán 0801', '14'], ['0827', '31.65'], ['0833', '1.234,5']])
  await expect(total()).toHaveText('1.280,15 €')
  await expect(refs().first()).toHaveValue('0801')
  await page.waitForTimeout(600)
  await shot('03-editor')
  await page.getByRole('button', { name: 'Guardar y crear otra' }).click()
  await toast('Borrador 0521 guardado')
  await expect(page.getByLabel('Número de factura')).toHaveValue('0522')
  await expect(page.getByRole('combobox', { name: 'Cliente' })).toHaveValue('Cliente Prueba Uno')
  await expect(refs()).toHaveCount(1)
  await expect(refs().first()).toBeFocused()
  await typeLines([['0801', '10']])
  await expect(page.getByText('Ya está en la factura 0521')).toBeVisible()
  await refs().first().fill('0400')
  await page.getByRole('button', { name: 'Guardar y crear otra' }).click()
  await expect(page.getByLabel('Número de factura')).toHaveValue('0523')
})

test('líneas: duplicar, ordenar, eliminar con deshacer y pegar desde Excel', async () => {
  await typeLines([['A1', '1'], ['A2', '2']])
  await page.keyboard.press('Alt+ArrowUp')
  await expect(refs().first()).toHaveValue('A2')
  await page.getByRole('button', { name: 'Duplicar albarán 1' }).click()
  await expect(total()).toHaveText('5,00 €')
  await page.getByRole('button', { name: 'Eliminar albarán 2' }).click()
  await expect(total()).toHaveText('3,00 €')
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(total()).toHaveText('5,00 €')
  await page.evaluate(() => {
    const transfer = new DataTransfer()
    transfer.setData('text', 'B1\t10,10\nALBARÁN B2\t20,20 €')
    const inputs = document.querySelectorAll('input[name=line-ref]')
    inputs[inputs.length - 1]!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect(total()).toHaveText('35,30 €')
})

test('importes no válidos no se guardan ni suman', async () => {
  await amounts().first().fill('12,345')
  await page.getByRole('button', { name: 'Guardar y crear otra' }).click()
  await expect(page.getByText('Importe no válido. Escríbelo así: 152,40').first()).toBeVisible()
  await expect(amounts().first()).toBeFocused()
  await expect(page.getByLabel('Número de factura')).toHaveValue('0523')
  await amounts().first().fill('2')
})

test('6. impuesto porcentual, gastos y ajustes', async () => {
  await page.locator('#impuesto-modo').selectOption('percent')
  await page.locator('#impuesto-nombre').fill('IMPUESTO DE PRUEBA')
  await page.locator('#impuesto-valor').fill('3,5')
  await page.getByLabel('Manipulación', { exact: true }).fill('1')
  await page.getByLabel('Envío', { exact: true }).fill('2,50')
  await page.getByRole('button', { name: /Añadir descuento/ }).click()
  await page.getByLabel('Nombre del ajuste').fill('DESCUENTO')
  await page.getByLabel('Valor').fill('-0,30')
  // 35,30 + 1,24 (1,2355) + 3,50 - 0,30
  await expect(total()).toHaveText('39,74 €')
})

test('11. cambiar de cliente sin salir y avisar antes de perder cambios', async () => {
  await page.getByRole('combobox', { name: 'Cliente' }).fill('Cliente Prueba Dos')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Crear cliente' }).click()
  await expect(page.getByRole('combobox', { name: 'Cliente' })).toHaveValue('Cliente Prueba Dos')
  await expect(total()).toHaveText('39,74 €')
  await page.getByRole('link', { name: 'Inicio' }).first().click()
  await expect(page.getByRole('heading', { name: 'Hay cambios sin guardar' })).toBeVisible()
  await page.getByRole('button', { name: 'Seguir editando' }).click()
  await page.keyboard.press('Control+s')
  await toast('Borrador 0523 guardado')
  await expect(page.getByRole('heading', { name: 'Factura 0523' })).toBeVisible()
})

test('8-9. número manual, duplicado rechazado y vuelta a automático', async () => {
  await page.getByRole('link', { name: 'Nueva factura' }).first().click()
  await page.getByRole('switch', { name: 'Numeración automática' }).click()
  await page.getByLabel('Número de factura').fill('520')
  await expect(page.getByText('Ya existe la factura 0520 en esta serie')).toBeVisible()
  await typeLines([['9001', '50']])
  await page.getByRole('button', { name: 'Guardar y volver' }).click()
  await expect(page.getByRole('heading', { name: 'Nueva factura' })).toBeVisible()
  await page.getByLabel('Número de factura').fill('0900')
  await page.getByLabel('Fecha').fill('2026-01-15')
  await page.getByRole('button', { name: 'Guardar y volver' }).click()
  await expect(page.getByRole('heading', { name: 'Enero de 2026' })).toBeVisible()
  await page.getByRole('link', { name: 'Nueva factura' }).first().click()
  await page.getByRole('switch', { name: 'Numeración automática' }).click()
  await expect(page.getByLabel('Número de factura')).toHaveValue('0524')
})

test('14. consultar por año y mes, buscar y ordenar', async () => {
  const archive = page.getByRole('navigation', { name: 'Archivo por años y meses' })
  await archive.getByRole('link', { name: '2025' }).click()
  await archive.getByRole('link', { name: 'Agosto' }).click()
  await expect(page.getByRole('heading', { name: 'Agosto de 2025' })).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(4)
  await page.getByRole('button', { name: 'Total' }).click()
  await expect(page.locator('tbody tr').first()).toContainText('0521')
  await page.getByLabel('Buscar').fill('0827')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Buscar').fill('')
  await page.getByLabel('Estado').selectOption('borrador')
  await expect(page.locator('tbody tr')).toHaveCount(3)
})

test('15. selección múltiple y finalizar en lote', async () => {
  await page.getByLabel('Seleccionar todas').check()
  await expect(page.getByText('3 seleccionadas')).toBeVisible()
  await shot('04-seleccion')
  await page.getByRole('button', { name: 'Finalizar 3 borradores' }).click()
  await page.locator('dialog').getByRole('button', { name: 'Finalizar' }).click()
  await toast('3 facturas finalizadas')
})

test('16. descargar varios PDF en un ZIP', async () => {
  await page.getByLabel('Estado').selectOption('')
  await page.getByLabel('Seleccionar todas').check()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar seleccionadas' }).click()])
  expect(download.suggestedFilename()).toBe('Facturas_2025_08.zip')
  const files = unzipSync(await bytesOf(download))
  expect(Object.keys(files).sort()).toEqual(['Factura_0520.pdf', 'Factura_0521.pdf', 'Factura_0522.pdf', 'Factura_0523.pdf'])
  for (const [name, total] of [['0520', '152,40 €'], ['0521', '1.280,15 €'], ['0522', '10,00 €'], ['0523', '39,74 €']] as const) {
    const text = await pdfText(files[`Factura_${name}.pdf`]!)
    expect(text).toContain(`FACTURA N.º ${name}`)
    expect(text).toContain(total)
  }
})

test('finalizada bloqueada; la corrección es una rectificativa', async () => {
  await page.getByRole('button', { name: 'Deseleccionar' }).click()
  await page.getByRole('link', { name: '0520' }).click()
  const id = page.url().split('/').at(-1)!
  await page.goto(`/#/factura/${id}/editar`)
  await expect(page.getByRole('button', { name: 'Rectificar…' })).toBeVisible()
  await page.getByRole('button', { name: 'Rectificar…' }).click()
  await page.getByLabel('Motivo').fill('Prueba de anulación')
  await page.getByRole('button', { name: 'Crear rectificativa' }).click()
  await expect(page.getByRole('heading', { name: 'Rectificativa de la 0520' })).toBeVisible()
  await expect(page.getByLabel('Número de factura')).toHaveValue('R-0001')
  await expect(total()).toHaveText('-152,40 €')
  await finish()
  await toast('Factura R-0001 finalizada')
  await page.getByRole('link', { name: 'factura 0520' }).click()
  await expect(page.getByText('Rectificada', { exact: true })).toBeVisible()
  await expect(page.locator('.total')).toHaveText('152,40 €')
})

test('cambiar el emisor no altera lo ya emitido', async () => {
  await page.getByRole('link', { name: 'Ajustes' }).first().click()
  await page.getByLabel('Nombre o razón social').fill('Emisor Cambiado')
  await page.getByRole('button', { name: 'Guardar tus datos' }).click()
  await toast('Datos guardados')
  await page.goto('/#/facturas/2025/8')
  await page.getByRole('button', { name: 'Acciones de la factura 0522' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Descargar PDF' }).click()])
  const text = await pdfText(await bytesOf(download))
  expect(text).toContain('Emisor Ficticio')
  expect(text).not.toContain('Emisor Cambiado')
})

test('18. los datos siguen tras recargar y se recupera lo no guardado', async () => {
  await page.reload()
  await expect(page.locator('tbody tr')).toHaveCount(4)
  await page.goto('/#/factura/nueva')
  await typeLines([['RECUPERAR', '77']])
  await page.waitForTimeout(900)
  page.once('dialog', (dialog) => void dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: 'Recuperarla' }).click()
  await expect(refs().first()).toHaveValue('RECUPERAR')
  await expect(total()).toHaveText('77,00 €')
  await page.getByRole('button', { name: 'Más' }).click()
  await page.getByRole('menuitem', { name: 'Descartar factura' }).click()
  await page.getByRole('button', { name: 'Descartar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Todas las facturas' })).toBeVisible()
})

test('19-20. exportar, borrar todo y restaurar', async () => {
  await page.goto('/#/ajustes')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar copia' }).click()])
  const path = await download.path()
  await page.getByRole('button', { name: 'Borrar todos los datos' }).click()
  await page.getByRole('button', { name: 'Borrar todo', exact: true }).click()
  await toast('Datos borrados')
  await page.locator('input[name=backup]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') })
  await toast('El archivo no es una copia de seguridad')
  await page.locator('input[name=backup]').setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: readFileSync(path) })
  await page.getByRole('button', { name: 'Sustituir y restaurar' }).click()
  await toast('Copia restaurada: 6 facturas y 2 clientes')
  await page.goto('/#/facturas')
  await expect(page.locator('tbody tr')).toHaveCount(6)
  await page.getByRole('link', { name: '0521' }).click()
  await expect(page.locator('.total')).toHaveText('1.280,15 €')
})

test('dos pestañas no pueden quedarse con el mismo número', async () => {
  const other = await page.context().newPage()
  for (const tab of [page, other]) {
    await tab.goto('/#/factura/nueva')
    await tab.getByLabel(/^Referencia del albarán/).first().fill('T1')
    await tab.getByLabel(/^Importe del albarán/).first().fill('1')
  }
  await Promise.all([page, other].map((tab) => tab.keyboard.press('Control+s')))
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible()
  await expect(other.getByText('Guardado', { exact: true })).toBeVisible()
  const numbers = await Promise.all([page, other].map((tab) => tab.getByLabel('Número de factura').inputValue()))
  expect(numbers.sort()).toEqual(['0524', '0525'])
  await other.close()
})
