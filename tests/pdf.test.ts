import { mkdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { createZip, invoiceFileName } from '@/documents/files'
import { BOTTOM, layoutDocument } from '@/documents/layout'
import { buildDocument } from '@/documents/model'
import { renderPdf } from '@/documents/render'
import { newSection } from '@/domain/lines'
import type { Invoice } from '@/domain/types'
import { fonts, testClient, testInvoice, testIssuer } from './helpers'

const loaded = fonts()
const model = (invoice: Invoice) => buildDocument(invoice, testIssuer(), invoice.client, new Map())
const render = (invoice: Invoice) => renderPdf(model(invoice), loaded)

async function read(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const pages: string[] = []
  for (let index = 1; index <= doc.numPages; index += 1) {
    const page = await doc.getPage(index)
    expect(page.view.map(Math.round)).toEqual([0, 0, 595, 842])
    pages.push((await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' '))
  }
  return pages
}

const keep = (name: string, bytes: Uint8Array) => {
  mkdirSync('e2e/salida', { recursive: true })
  writeFileSync(`e2e/salida/${name}`, bytes)
}
const many = (count: number) =>
  Array.from({ length: count }, (_, i): [string, number] => [String(1000 + i), 1000 + i * 37])

describe('documento PDF', () => {
  it('contiene los bloques de la referencia como texto real', async () => {
    const bytes = render(testInvoice([['761/762', 15240], ['0801', 1850], ['0827', 3165], ['0833', 1850]], { number: '0520', status: 'issued' }))
    keep('Factura_0520.pdf', bytes)
    const [text, ...rest] = await read(bytes)
    expect(rest).toHaveLength(0)
    for (const value of [
      'FACTURA N.º 0520', 'FECHA: 31/08/2025', 'A:', 'Cliente de Prueba, S.L.', 'TIENDA NORTE', 'Pago mensual',
      'GRUPO / MARCA', 'NORTE', 'ALBARÁN RELACIONADO', 'ALBARÁN 761/762', '152,40 €', 'SUBTOTAL',
      'IMPUESTO SOBRE LAS VENTAS', 'MANIPULACIÓN Y ENVÍO', 'TOTAL A PAGAR', '221,05 €', '¡GRACIAS POR SU CONFIANZA!',
    ]) expect(text).toContain(value)
    expect(text).not.toContain('BORRADOR')
  })

  it.each([1, 2, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 120])(
    'con %i albaranes no pierde, repite ni corta nada', async (count) => {
      const invoice = testInvoice(many(count), { number: '0600' })
      const pages = layoutDocument(model(invoice), (text, size) => text.length * size * 0.55)
      const texts = pages.flat().flatMap((op) => (op.kind === 'text' ? [op.text] : []))
      expect(texts.filter((text) => /^ALBARÁN \d/.test(text))).toEqual(many(count).map(([ref]) => `ALBARÁN ${ref}`))
      expect(texts.filter((text) => text === 'TOTAL A PAGAR')).toHaveLength(1)
      for (const op of pages.flat()) {
        if (op.kind === 'line') expect(Math.max(op.y1, op.y2)).toBeLessThanOrEqual(BOTTOM + 0.01)
      }
      const totalsPage = pages.find((ops) => ops.some((op) => op.kind === 'text' && op.text === 'SUBTOTAL'))!
      expect(totalsPage.some((op) => op.kind === 'text' && /^ALBARÁN \d/.test(op.text))).toBe(true)
    })

  it('numera las páginas y repite la cabecera', async () => {
    const bytes = render(testInvoice(many(80), { number: '0601', status: 'issued' }))
    keep('Factura_0601_80-lineas.pdf', bytes)
    const pages = await read(bytes)
    expect(pages.length).toBeGreaterThan(1)
    pages.forEach((page, index) => {
      expect(page).toContain(`Página ${index + 1} de ${pages.length}`)
      expect(page).toContain('0601')
    })
    expect(pages[1]).toContain('ALBARÁN RELACIONADO')
  })

  it('agrupa por centros y soporta textos muy largos', async () => {
    const invoice = testInvoice([['1', 100]], { number: '0602', status: 'issued' })
    invoice.sections[0]!.center = 'CENTRO LOGÍSTICO DE NOMBRE EXTRAORDINARIAMENTE LARGO DEL SUR'
    const second = newSection('OESTE')
    second.lines = testInvoice([['referencia-larguísima-'.repeat(8), 123456789], ['3', -500]]).sections[0]!.lines
    invoice.sections.push(second)
    invoice.client!.name = 'Compañía Ñandú de Distribución y Logística Integral de Archipiélagos, S.A.U. '.repeat(2)
    invoice.paymentText = 'Texto de pago largo. '.repeat(40)
    const bytes = render(invoice)
    keep('Factura_0602_textos-largos.pdf', bytes)
    const text = (await read(bytes)).join(' ')
    expect(text).toContain('OESTE')
    expect(text).toContain('1.234.567,89 €')
    expect(text).toContain('-5,00 €')
  })

  it('omite la columna de concepto cuando no se usa', async () => {
    const invoice = testInvoice([['1', 100]], { number: '0603', concept: '', status: 'issued' })
    invoice.sections[0]!.center = ''
    const bytes = render(invoice)
    keep('Factura_0603_sin-concepto.pdf', bytes)
    expect((await read(bytes))[0]).not.toContain('CONCEPTO')
  })

  it('marca los borradores y el impuesto sin decidir', async () => {
    const invoice = testInvoice([['1', 100]], { number: '7 😀' })
    invoice.tax.mode = 'pending'
    const [text] = await read(render(invoice))
    expect(text).toContain('BORRADOR')
    expect(text).toContain('Sin definir')
  })

  it('usa los datos congelados del emisor y no los actuales', async () => {
    const invoice = testInvoice([['1', 100]], { number: '8', status: 'issued', issuer: { ...testIssuer(), name: 'Nombre Antiguo' } })
    expect((await read(render(invoice)))[0]).toContain('Nombre Antiguo')
  })
})

describe('ZIP', () => {
  it('cada archivo contiene su factura, sin pisarse', async () => {
    const invoices = Array.from({ length: 12 }, (_, i) =>
      testInvoice([[String(i), 100 + i]], { number: String(i + 1).padStart(4, '0'), status: 'issued', client: testClient() }))
    invoices.push(testInvoice([['x', 9999]], { number: '0001', seriesId: 'otra', status: 'issued' }))
    const files = unzipSync(await createZip(invoices.map((invoice) => ({ name: invoiceFileName(invoice), bytes: render(invoice) }))))
    expect(Object.keys(files)).toHaveLength(13)
    for (const invoice of invoices.slice(0, 12)) {
      expect((await read(files[`Factura_${invoice.number}.pdf`]!))[0]).toContain(`N.º ${invoice.number}`)
    }
    expect((await read(files['Factura_0001_2.pdf']!))[0]).toContain('99,99 €')
  })
})
