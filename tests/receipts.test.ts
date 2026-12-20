import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createWorker, type Worker } from 'tesseract.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { completeSettings, emptyClient } from '@/domain/factories'
import { lineLabel } from '@/domain/lines'
import { doubtfulFields, duplicateIssues, receiptIssues } from '@/domain/receipts/checks'
import { lastDayOfMonth, planInvoices, summarize } from '@/domain/receipts/grouping'
import { ExtractionError, parseReceiptText, validated, type ReadText } from '@/domain/receipts/parse'
import { lineAmount, parseCents, parseLitres, parseUnitPrice } from '@/domain/receipts/quantities'
import { schemaErrors } from '@/domain/receipts/schema'
import { stationDisplayName, stationId, stationKey } from '@/domain/receipts/stations'
import { batchCsv } from '@/domain/receipts/summary'
import { MANUAL, type Receipt, type ReceiptData } from '@/domain/receipts/types'
import type { Client, Invoice, Settings } from '@/domain/types'
import { fromOcr, fromPdfText, plainText, type OcrPage } from '@/import/read'

/*
 * Tres albaranes de prueba con datos ficticios (tests/fixtures/albaranes):
 * uno de DISA, uno de Shell y uno de DISA mal fotografiado (torcido, borroso y
 * con sombra). Se leen con el mismo OCR que usa la aplicación, sin red.
 */
const FIXTURES = 'tests/fixtures/albaranes'
const read: Record<string, ReadText> = {}
let worker: Worker

beforeAll(async () => {
  worker = await createWorker('spa', 1, {
    langPath: 'node_modules/@tesseract.js-data/spa/4.0.0_best_int', gzip: true, cacheMethod: 'none',
  })
  for (const name of ['disa-la-aldea', 'shell-la-aldea', 'disa-mal-fotografiado']) {
    const { data } = await worker.recognize(`${FIXTURES}/${name}.png`, {}, { blocks: true })
    read[name] = fromOcr(data as unknown as OcrPage)
  }
}, 120_000)
afterAll(async () => { await worker?.terminate() })

let sequence = 0
function receipt(data: ReceiptData, file?: string, hash?: string): Receipt {
  sequence += 1
  file ??= `foto-${sequence}.png`
  hash ??= `hash-${sequence}`
  return {
    id: `r${sequence}`, batchId: 'lote', fileName: file, fileType: 'image/png', fileHash: hash,
    status: 'extracted', error: '', rawText: '', method: 'ocr', data, invoiceId: null,
    createdAt: `2026-12-01T00:00:${String(sequence).padStart(2, '0')}Z`, updatedAt: '',
  }
}

const fileHash = (name: string) => createHash('sha256').update(readFileSync(`${FIXTURES}/${name}.png`)).digest('hex')

/** Lo que hace la pantalla de revisión al corregir un campo: valor nuevo y confianza manual. */
function correct(data: ReceiptData, changes: Partial<ReceiptData>): ReceiptData {
  const next = { ...structuredClone(data), ...changes }
  for (const key of Object.keys(changes)) {
    if (key in next.confidence) next.confidence[key as keyof ReceiptData['confidence']] = MANUAL
  }
  return next
}

const disaClient: Client = { ...emptyClient(), id: 'c-disa', name: 'Cliente DISA (PRUEBA)' }
const shellClient: Client = { ...emptyClient(), id: 'c-shell', name: 'Cliente Shell (PRUEBA)' }
const clients = new Map([disaClient, shellClient].map((client) => [client.id, client]))

function settings(): Settings {
  const base = completeSettings(undefined)
  return {
    ...base,
    // El impuesto sale de la configuración, como en una factura escrita a mano.
    defaultTax: { mode: 'percent', label: 'IGIC', rate: 0, amount: null, includeCharges: false },
    fuelImport: { ...base.fuelImport, clientIds: { DISA: disaClient.id, SHELL: shellClient.id } },
  }
}

describe('lectura de albaranes con OCR', () => {
  it('lee completo el albarán de DISA', () => {
    const data = parseReceiptText(read['disa-la-aldea']!)
    expect(data).toMatchObject({
      kind: 'albaran', number: '104233', date: '2026-11-03', brand: 'DISA', plate: '1234-ABC',
      base: 6007, total: 6007, taxes: [{ label: 'IGIC', rate: 0, amount: 0 }],
    })
    expect(data.lines).toEqual([expect.objectContaining({ product: 'GASOLEO A', litres: 45200, unitPrice: 1329, amount: 6007 })])
    expect(stationDisplayName('DISA', data.station)).toBe('LA ALDEA')
    expect(receiptIssues(data, '2026-12-20')).toEqual([])
    expect([...doubtfulFields(data)]).toEqual([])
  })

  it('lee el de Shell y marca en rojo lo que el OCR no tiene claro', () => {
    const data = parseReceiptText(read['shell-la-aldea']!)
    expect(data).toMatchObject({
      number: 'S-55817', date: '2026-11-12', brand: 'SHELL', plate: '5678-XYZ', base: 4377, total: 4377,
    })
    expect(data.lines[0]).toMatchObject({ product: 'SIN PLOMO 95', litres: 30000, unitPrice: 1459, amount: 4377 })
    expect(stationDisplayName('SHELL', data.station)).toBe('SHELL LA ALDEA')
    // El OCR lee bien «S-55817» pero con poca seguridad: se pide revisarlo, sin bloquear.
    expect(doubtfulFields(data).has('number')).toBe(data.confidence.number < 85)
    expect(receiptIssues(data, '2026-12-20')).toEqual([])
  })

  it('no inventa lo que no se lee en la foto mala: lo deja vacío y lo marca', () => {
    const text = plainText(read['disa-mal-fotografiado']!)
    expect(text).toContain('104251')
    const data = parseReceiptText(read['disa-mal-fotografiado']!)
    expect(data).toMatchObject({ number: '104251', date: '2026-11-18', brand: 'DISA', base: null })
    // El total sale cortado («69,») y el importe de la línea no se lee: quedan vacíos.
    expect(data.total).toBeNull()
    expect(data.lines[0]?.amount ?? null).toBeNull()
    const doubtful = doubtfulFields(data)
    expect(doubtful.has('total')).toBe(true)
    expect(doubtful.has('line-0-amount')).toBe(true)
    expect(receiptIssues(data, '2026-12-20')).toContainEqual({ field: 'total', level: 'error', message: 'Falta el total.' })
  })

  it('rechaza un documento sin texto', () => {
    expect(() => parseReceiptText({ lines: [] })).toThrow(ExtractionError)
  })
})

describe('facturas por estación y mes', () => {
  function batch() {
    const disa = receipt(parseReceiptText(read['disa-la-aldea']!), 'disa.png', fileHash('disa-la-aldea'))
    const shell = receipt(parseReceiptText(read['shell-la-aldea']!), 'shell.jpg', fileHash('shell-la-aldea'))
    const bad = receipt(parseReceiptText(read['disa-mal-fotografiado']!), 'mala.heic', fileHash('disa-mal-fotografiado'))
    // Corrección a mano en la pantalla de revisión, mirando la foto.
    bad.data = correct(bad.data, { total: 6924 })
    bad.data.lines[0] = { ...bad.data.lines[0]!, amount: 6924, confidence: { ...bad.data.lines[0]!.confidence, amount: MANUAL } }
    return { disa, shell, bad }
  }

  it('agrupa por estación, con el nombre de DISA sin la marca y el de Shell con ella', () => {
    const { disa, shell, bad } = batch()
    expect(receiptIssues(bad.data, '2026-12-20')).toEqual([])
    const plans = planInvoices([shell, bad, disa], { settings: settings(), clients, invoices: [], storedReceipts: [] })

    expect(plans.map((plan) => plan.stationName)).toEqual(['LA ALDEA', 'SHELL LA ALDEA'])
    const [aldea, shellAldea] = plans as [typeof plans[0], typeof plans[0]]

    expect(aldea.invoice.sections).toHaveLength(1)
    expect(aldea.invoice.sections[0]!.center).toBe('LA ALDEA')
    expect(aldea.invoice.sections[0]!.lines.map((line) => [lineLabel(line.ref), line.amount]))
      .toEqual([['ALBARÁN 104233', 6007], ['ALBARÁN 104251', 6924]])
    expect(aldea.invoice.clientId).toBe(disaClient.id)
    expect(aldea.invoice.seriesId).toBe('gasolineras')
    expect(aldea.invoice.date).toBe('2026-11-30')
    expect(aldea.totals).toMatchObject({ subtotal: 12931, tax: 0, total: 12931, lineCount: 2 })

    expect(shellAldea.invoice.sections[0]!.center).toBe('SHELL LA ALDEA')
    expect(shellAldea.invoice.clientId).toBe(shellClient.id)
    expect(shellAldea.totals.total).toBe(4377)

    expect(summarize(plans)).toEqual({ receipts: 3, invoices: 2, receiptsTotal: 17308, invoicesTotal: 17308 })
  })

  it('aplica el impuesto de la configuración, no uno fijo en el código', () => {
    const { disa } = batch()
    const custom = settings()
    custom.defaultTax = { ...custom.defaultTax, rate: 700 }
    const [plan] = planInvoices([disa], { settings: custom, clients, invoices: [], storedReceipts: [] })
    expect(plan!.totals).toMatchObject({ subtotal: 6007, tax: 420, total: 6427 })
  })

  it('separa meses distintos de la misma estación', () => {
    const { disa } = batch()
    const december = receipt(correct(disa.data, { number: '104900', date: '2026-12-02' }))
    const plans = planInvoices([disa, december], { settings: settings(), clients, invoices: [], storedReceipts: [] })
    expect(plans.map((plan) => [plan.stationName, plan.month])).toEqual([['LA ALDEA', '2026-11'], ['LA ALDEA', '2026-12']])
  })

  it('añade al borrador del mismo mes de una importación anterior en vez de crear otra factura', () => {
    const { disa, bad } = batch()
    const first = planInvoices([disa], { settings: settings(), clients, invoices: [], storedReceipts: [] })[0]!
    const saved: Invoice = { ...first.invoice, number: 'G-0001' }
    const stored = [{ ...disa, status: 'invoiced' as const, invoiceId: saved.id }]
    const [second] = planInvoices([bad], { settings: settings(), clients, invoices: [saved], storedReceipts: stored })
    expect(second!.appended).toBe(true)
    expect(second!.invoice.id).toBe(saved.id)
    expect(second!.invoice.number).toBe('G-0001')
    expect(second!.invoice.sections[0]!.lines.map((line) => line.ref)).toEqual(['104233', '104251'])
    expect(second!.totals.total).toBe(12931)
  })

  it('si el borrador anterior ya está finalizado, crea una factura nueva', () => {
    const { disa, bad } = batch()
    const first = planInvoices([disa], { settings: settings(), clients, invoices: [], storedReceipts: [] })[0]!
    const issued: Invoice = { ...first.invoice, number: 'G-0001', status: 'issued' }
    const stored = [{ ...disa, status: 'invoiced' as const, invoiceId: issued.id }]
    const [second] = planInvoices([bad], { settings: settings(), clients, invoices: [issued], storedReceipts: stored })
    expect(second!.appended).toBe(false)
    expect(second!.invoice.id).not.toBe(issued.id)
  })

  it('deja la factura sin cliente si no se ha elegido a quién se factura esa marca', () => {
    const { shell } = batch()
    const custom = settings()
    custom.fuelImport.clientIds.SHELL = null
    const [plan] = planInvoices([shell], { settings: custom, clients, invoices: [], storedReceipts: [] })
    expect(plan!.client).toBeNull()
  })

  it('genera un CSV para Excel con cada albarán y los totales del lote', () => {
    const { disa, shell, bad } = batch()
    const plans = planInvoices([disa, shell, bad], { settings: settings(), clients, invoices: [], storedReceipts: [] })
    const saved = new Map(plans.map((plan, index) => [plan.invoice.id, { ...plan.invoice, number: `G-000${index + 1}` }]))
    const csv = batchCsv(plans, saved)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const rows = csv.trim().split('\r\n')
    expect(rows).toContain('G-0001;30/11/2026;Cliente DISA (PRUEBA);DISA;LA ALDEA;104233;03/11/2026;1234-ABC;GASOLEO A;45,20;1,329;60,07;60,07;0,00;60,07')
    expect(rows.at(-1)).toBe('TOTAL LOTE;2 facturas;;3 albaranes nuevos;;;173,08')
  })
})

describe('nombres de estación', () => {
  it('la misma estación escrita de formas distintas es una sola', () => {
    const variants = ['ESTACION DE SERVICIO LA ALDEA', 'E.S. DISA La Aldea', 'Estación de Servicio  la aldéa', 'DISA - LA ALDEA']
    expect(new Set(variants.map((name) => stationId('DISA', name)))).toEqual(new Set(['DISA::LA ALDEA']))
    expect(variants.map((name) => stationDisplayName('DISA', name))).toEqual(['LA ALDEA', 'LA ALDEA', 'LA ALDÉA', 'LA ALDEA'])
    expect(stationDisplayName('SHELL', 'E.S. SHELL LA ALDEA')).toBe('SHELL LA ALDEA')
    // Los dos ejemplos de factura reales: 06123 (DISA) y 06124 (Shell).
    expect(stationDisplayName('DISA', 'E.S. DISA Tamaraceite')).toBe('TAMARACEITE')
    expect(stationDisplayName('SHELL', 'Shell Gáldar')).toBe('SHELL GÁLDAR')
    expect(stationDisplayName('SHELL', 'ESTACION DE SERVICIO SHELL GALDAR')).toBe('SHELL GALDAR')
    expect(stationDisplayName('DISA', 'Estación de Servicio San Nicolás de Tolentino')).toBe('SAN NICOLÁS DE TOLENTINO')
    expect(stationKey('Agüimes')).toBe(stationKey('AGUIMES'))
  })

  it('la misma estación de dos marcas son dos estaciones', () => {
    expect(stationId('DISA', 'La Aldea')).not.toBe(stationId('SHELL', 'La Aldea'))
  })

  it('a igualdad de apariciones, imprime la grafía con tildes', () => {
    const base = parseReceiptText({ lines: [{ words: [{ text: 'DISA', confidence: 99 }] }] })
    const plain = receipt({ ...base, number: '1', date: '2026-11-01', station: 'E.S. AGUIMES', total: 100 })
    const accented = receipt({ ...base, number: '2', date: '2026-11-02', station: 'Agüimes', total: 100 })
    const [plan] = planInvoices([plain, accented], { settings: settings(), clients, invoices: [], storedReceipts: [] })
    expect(plan!.stationName).toBe('AGÜIMES')
  })
})

describe('comprobaciones', () => {
  const base = (): ReceiptData => parseReceiptText(read['disa-la-aldea']!)

  it('detecta la misma imagen subida dos veces aunque cambie el nombre', () => {
    const one = receipt(base(), 'a.png', 'mismo')
    const two = receipt(base(), 'b.png', 'mismo')
    const issues = duplicateIssues([one, two], [])
    expect(issues.has(one.id)).toBe(false)
    expect(issues.get(two.id)).toMatchObject({ level: 'error', message: 'Es la misma imagen que «a.png».' })
  })

  it('detecta el mismo albarán de la misma estación, también contra lo ya facturado', () => {
    const old = { ...receipt(base(), 'antiguo.png'), status: 'invoiced' as const, invoiceId: 'f1' }
    const again = receipt(correct(base(), { station: 'E.S. DISA  LA ALDEA', number: '0104233' }), 'nuevo.png')
    expect(duplicateIssues([again], [old]).get(again.id)?.message)
      .toBe('Mismo número y estación que ya facturado (antiguo.png).')
    const otherStation = receipt(correct(base(), { station: 'Arguineguín' }), 'otra.png')
    expect(duplicateIssues([otherStation], [old]).has(otherStation.id)).toBe(false)
  })

  // Los importes llevan espacio irrompible antes del €; se compara con espacio normal.
  const messagesOf = (data: ReceiptData) =>
    receiptIssues(data, '2026-12-20').map((issue) => `${issue.field}/${issue.level}: ${issue.message.replace(/\u00a0/g, ' ')}`)

  it('avisa si las líneas no cuadran con la base o la base y el impuesto con el total', () => {
    expect(messagesOf(correct(base(), { total: 6100 })))
      .toEqual(['total/warning: Base más impuestos da 60,07 €, pero el total es 61,00 €.'])
    const wrongLine = base()
    wrongLine.lines[0]!.amount = 6107
    const messages = messagesOf(wrongLine).map((message) => message.split(': ')[1])
    expect(messages).toContain('Litros × precio da 60,07 €, pero el importe es 61,07 €.')
    expect(messages).toContain('Las líneas suman 61,07 € y el albarán dice 60,07 €.')
  })

  it('la salida de la extracción cumple el esquema y rechaza lo que no', () => {
    expect(schemaErrors(base())).toEqual([])
    expect(() => validated({ ...base(), total: 60.07 })).toThrow(/total: se esperaba integer/)
    expect(() => validated({ ...base(), brand: 'REPSOL' })).toThrow(/brand: valor no permitido/)
    const missing: Record<string, unknown> = { ...base() }
    delete missing.confidence
    expect(schemaErrors(missing)).toContain('$.confidence: falta')
  })
})

describe('cantidades sin coma flotante', () => {
  it('lee litros, precios e importes como enteros', () => {
    expect(parseLitres('45,20')).toBe(45200)
    expect(parseLitres('1.234,567')).toBe(1234567)
    expect(parseUnitPrice('1,329')).toBe(1329)
    expect(parseUnitPrice('1.4595')).toBe(1460)
    expect(parseCents('0,10')).toBe(10)
    expect(parseCents('abc')).toBeNull()
  })

  it('litros × precio redondea al céntimo sin errores de coma flotante', () => {
    expect(lineAmount(45200, 1329)).toBe(6007) // 60,0708
    expect(lineAmount(30000, 1459)).toBe(4377)
    expect(lineAmount(1000, 1005)).toBe(101) // 1,005 € → 1,01 € (con float daría 1,00)
    expect(0.1 + 0.2).not.toBe(0.3)
    expect(parseCents('0,1')! + parseCents('0,2')!).toBe(parseCents('0,3'))
  })

  it('reconstruye las líneas de un PDF con texto', () => {
    const text = fromPdfText([
      { str: 'ALBARAN N.: 7', transform: [1, 0, 0, 1, 10, 700] },
      { str: 'FECHA: 01/11/2026', transform: [1, 0, 0, 1, 10, 680] },
      { str: 'TOTAL', transform: [1, 0, 0, 1, 10, 600] },
      { str: '12,00', transform: [1, 0, 0, 1, 200, 601] },
    ])
    expect(plainText(text)).toBe('ALBARAN N.: 7\nFECHA: 01/11/2026\nTOTAL 12,00')
  })

  it('el último día del mes tiene en cuenta los bisiestos', () => {
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29')
    expect(lastDayOfMonth('2026-02')).toBe('2026-02-28')
  })
})
