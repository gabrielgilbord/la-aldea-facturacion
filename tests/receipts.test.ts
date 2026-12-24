import { createWorker, type Worker } from 'tesseract.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { completeSettings, emptyClient } from '@/domain/factories'
import { lineLabel } from '@/domain/lines'
import { doubtfulFields, duplicateIssues, receiptIssues } from '@/domain/receipts/checks'
import { defaultMonth, lastDayOfMonth, planInvoices, summarize } from '@/domain/receipts/grouping'
import { ExtractionError, mergeReadings, parseReceipts, type ReadText } from '@/domain/receipts/parse'
import { parseCents } from '@/domain/receipts/quantities'
import { matchKnownStation, stationDisplayName, stationId, stationKey, storeName } from '@/domain/receipts/stations'
import { batchCsv } from '@/domain/receipts/summary'
import { upgradeReceipt, type Receipt, type ReceiptData } from '@/domain/receipts/types'
import type { Client, Invoice, Settings } from '@/domain/types'
import { fromOcr, fromPdfText, plainText, type OcrPage } from '@/import/read'

/*
 * Fotos de prueba con datos ficticios (tests/fixtures/albaranes). Se leen con el
 * mismo OCR que usa la aplicación, sin red. Aquí se prueba una sola pasada; la
 * aplicación además relee cada recorte ampliado (e2e/importar.spec.ts).
 */
const FILES = ['disa-la-aldea.png', 'shell-la-aldea.png', 'disa-mal-fotografiado.png', 'cuatro-en-la-mesa.jpg', 'tres-apilados.jpg']
const read: Record<string, ReadText> = {}
let worker: Worker

beforeAll(async () => {
  worker = await createWorker('spa', 1, {
    langPath: 'node_modules/@tesseract.js-data/spa/4.0.0_best_int', gzip: true, cacheMethod: 'none',
  })
  for (const name of FILES) {
    const { data } = await worker.recognize(`tests/fixtures/albaranes/${name}`, {}, { blocks: true })
    read[name] = fromOcr(data as unknown as OcrPage)
  }
}, 120_000)
afterAll(async () => { await worker?.terminate() })

const readingsOf = (name: string, known: string[] = []) => parseReceipts(read[name]!, known).map((item) => item.reading)

/** Texto escrito a mano en la prueba, con una posición por palabra. */
const textOf = (...lines: string[]): ReadText => ({
  lines: lines.map((line, row) => ({
    words: [...line.matchAll(/\S+/g)].map((match) => ({
      text: match[0], confidence: 95,
      box: { x0: match.index * 10, x1: (match.index + match[0].length) * 10, y0: row * 30, y1: row * 30 + 20 },
    })),
  })),
})
const parsed = (...lines: string[]) => parseReceipts(textOf(...lines)).map(({ reading }) => [reading.number, reading.station, reading.total])

let sequence = 0
function receipt(changes: Partial<ReceiptData> = {}, extra: Partial<Receipt> = {}): Receipt {
  sequence += 1
  return {
    id: `r${sequence}`, batchId: 'lote', fileName: `foto-${sequence}.png`, fileType: 'image/png', fileHash: `hash-${sequence}`,
    status: 'extracted', error: '', rawText: '', method: 'ocr', invoiceId: null,
    data: { number: '104233', station: 'La Aldea', total: 6007, month: '2026-11', confidence: { number: 95, station: 95, total: 95 }, ...changes },
    createdAt: `2026-12-01T00:00:${String(sequence % 60).padStart(2, '0')}Z`, updatedAt: '', ...extra,
  }
}

const disaClient: Client = { ...emptyClient(), id: 'c-disa', name: 'Cliente DISA (PRUEBA)' }
const shellClient: Client = { ...emptyClient(), id: 'c-shell', name: 'Cliente Shell (PRUEBA)' }
const clients = new Map([disaClient, shellClient].map((client) => [client.id, client]))
function settings(): Settings {
  const base = completeSettings(undefined)
  return {
    ...base,
    defaultTax: { mode: 'percent', label: 'IGIC', rate: 0, amount: null, includeCharges: false },
    fuelImport: { ...base.fuelImport, clientIds: { DISA: disaClient.id, SHELL: shellClient.id } },
  }
}
const context = (changes = {}) => ({ settings: settings(), clients, invoices: [], storedReceipts: [], ...changes })

describe('lectura de fotos', () => {
  it('de un albarán saca solo número, tienda y precio', () => {
    const [reading, ...rest] = readingsOf('disa-la-aldea.png')
    expect(rest).toEqual([])
    expect(reading).toMatchObject({ number: '104233', total: 6007 })
    expect(Object.keys(reading!).sort()).toEqual(['confidence', 'number', 'station', 'total'])
    expect(storeName(reading!.station)).toBe('LA ALDEA')
    expect([...doubtfulFields({ ...reading!, month: '2026-11' })]).toEqual([])

    const [shell] = readingsOf('shell-la-aldea.png')
    expect(shell).toMatchObject({ number: 'S-55817', total: 4377 })
    expect(storeName(shell!.station)).toBe('SHELL LA ALDEA')
  })

  it('separa cuatro albaranes sueltos y torcidos en la misma foto', () => {
    const found = readingsOf('cuatro-en-la-mesa.jpg', ['SHELL AGÜIMES'])
    expect(found.map((item) => [item.number, storeName(item.station)]).sort()).toEqual([
      ['4101', 'SHELL GÁLDAR'], ['4102/4103', 'TAMARACEITE'], ['4107', 'ARUCAS'], ['4110', 'SHELL AGÜIMES'],
    ])
    // Los precios leídos son los suyos; el que no se lee en esta pasada queda vacío, no se inventa.
    const expected: Record<string, number> = { '4101': 1680, '4102/4103': 6885, '4107': 1200, '4110': 103115 }
    for (const item of found) if (item.total !== null) expect(item.total).toBe(expected[item.number])
  })

  it('separa tres albaranes apilados', () => {
    expect(readingsOf('tres-apilados.jpg').map((item) => [item.number, item.station, item.total])).toEqual([
      ['4120', 'Tamaraceite', 1440], ['4121', 'Shell Gáldar', 1535], ['4122', 'Arucas', 1425],
    ])
  })

  it('si el precio no se lee, lo deja vacío aunque haya otros números', () => {
    const [reading] = readingsOf('disa-mal-fotografiado.png')
    expect(reading).toMatchObject({ number: '104251', total: null })
    expect(receiptIssues({ ...reading!, month: '' })).toEqual([{ field: 'total', message: 'Falta el precio.' }])
  })

  it('rechaza una foto sin texto', () => {
    expect(() => parseReceipts({ lines: [] })).toThrow(ExtractionError)
  })

  it('de varias lecturas se queda con el dato más seguro de cada una', () => {
    expect(mergeReadings([
      { number: '41O1', station: 'Arucas', total: null, confidence: { number: 50, station: 96, total: 0 } },
      { number: '4101', station: 'Aruca', total: 1200, confidence: { number: 95, station: 60, total: 90 } },
    ])).toEqual({ number: '4101', station: 'Arucas', total: 1200, confidence: { number: 95, station: 96, total: 90 } })
  })
})

describe('formatos de albarán', () => {
  it('entiende distintas formas de escribir el número', () => {
    for (const [line, number] of [
      ['ALBARÁN 758/759', '758/759'], ['Albarán Nº: 0314', '0314'], ['ALBARAN N2 4107', '4107'], ['Nº ALBARÁN: A-120', 'A-120'],
      ['ALBARÁN DE ENTREGA NÚMERO 55', '55'], ['Albaran N.: 104233 Fecha: 03/11/2026', '104233'],
    ] as const) expect(parsed(line)[0]![0], line).toBe(number)
  })

  it('no confunde la fecha ni un importe con el número', () => {
    expect(parsed('ALBARÁN 03/11/2026', 'TOTAL 5,00')[0]![0]).toBe('')
    expect(parsed('ALBARÁN 12,50')[0]![0]).toBe('')
    expect(parsed('ALBARÁN', 'Nº 4520', 'TOTAL 5,00')[0]![0]).toBe('4520')
  })

  it('usa el total y no el subtotal, los litros ni el impuesto', () => {
    expect(parsed('ALBARÁN 10', 'SUBTOTAL 90,00', 'TOTAL LITROS 45,20', 'IGIC 7,00% 6,30', 'TOTAL A PAGAR 1.096,30 €')[0]![2]).toBe(109630)
    expect(parsed('ALBARÁN 10', 'Queques 4,00', 'Polvitos 6,00')[0]![2]).toBeNull()
    expect(parsed('ALBARÁN 10', 'Queques 4,00')[0]![2]).toBe(400)
  })

  it('no toma por tienda al emisor ni a la razón social', () => {
    expect(parsed('M LA ALDEA REPOSTERÍA', 'ALBARÁN 10', 'CLIENTE: PRODALCA ESPAÑA S.A.U.', 'TOTAL 5,00')[0]![1]).toBe('')
    expect(parsed('DISA RED DE SERVICIOS S.A.U.', 'ALBARÁN 10', 'E.S. DISA TAMARACEITE', 'TOTAL 5,00')[0]![1]).toBe('DISA TAMARACEITE')
    expect(parsed('SHELL', 'Tienda: Gáldar Fecha: 01/12/2026', 'ALBARÁN 10')[0]![1]).toBe('SHELL Gáldar')
  })

  it('el mismo número repetido en el papel es un solo albarán', () => {
    expect(parsed('ALBARÁN 10', 'TOTAL 5,00', 'COPIA ALBARÁN 10')).toHaveLength(1)
  })

  it('separa también los de un PDF con texto', () => {
    const item = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y] })
    const text = fromPdfText([
      item('ALBARAN N.: 71', 10, 700), item('Tienda: Arucas', 10, 680), item('TOTAL', 10, 660), item('12,00', 200, 661),
      item('ALBARAN N.: 72', 10, 500), item('Tienda: Telde', 10, 480), item('TOTAL', 10, 460), item('8,50', 200, 460),
    ])
    expect(plainText(text).split('\n')[2]).toBe('TOTAL 12,00')
    expect(parseReceipts(text).map(({ reading }) => [reading.number, reading.station, reading.total]))
      .toEqual([['71', 'Arucas', 1200], ['72', 'Telde', 850]])
  })
})

describe('tiendas', () => {
  it('reconoce una tienda ya usada aunque el OCR falle en alguna letra', () => {
    const known = ['SHELL GÁLDAR', 'TAMARACEITE', 'ARUCAS']
    expect(matchKnownStation('Tamaraceile', known)).toEqual({ name: 'TAMARACEITE', exact: false })
    expect(matchKnownStation('E.S. Shell Galdar', known)).toEqual({ name: 'SHELL GÁLDAR', exact: true })
    // Otra marca es otra tienda, y un nombre distinto no se fuerza.
    expect(matchKnownStation('Gáldar', known)).toBeNull()
    expect(matchKnownStation('Telde', known)).toBeNull()
    const [found] = parseReceipts(textOf('ALBARÁN 10', 'Avda. Tamaraceite 5', 'TOTAL 5,00'), known)
    expect(found!.reading.station).toBe('TAMARACEITE')
  })

  it('la misma escrita de formas distintas es una sola', () => {
    const variants = ['ESTACION DE SERVICIO LA ALDEA', 'E.S. DISA La Aldea', 'Estación de Servicio  la aldéa', 'DISA - LA ALDEA']
    expect(new Set(variants.map((name) => stationId('DISA', name)))).toEqual(new Set(['DISA::LA ALDEA']))
    expect(stationDisplayName('DISA', 'E.S. DISA Tamaraceite')).toBe('TAMARACEITE')
    expect(storeName('Shell Gáldar')).toBe('SHELL GÁLDAR')
    expect(storeName('San Nicolás de Tolentino')).toBe('SAN NICOLÁS DE TOLENTINO')
    expect(stationKey('Agüimes')).toBe(stationKey('AGUIMES'))
  })
})

describe('facturas por tienda', () => {
  const batch = () => [
    receipt({ number: '104251', total: 6924 }), receipt({ station: 'Shell La Aldea', number: 'S-55817', total: 4377 }), receipt(),
  ]

  it('agrupa por tienda, con una línea por albarán', () => {
    const plans = planInvoices(batch(), context())
    expect(plans.map((plan) => plan.stationName)).toEqual(['LA ALDEA', 'SHELL LA ALDEA'])
    const [aldea, shell] = plans as [typeof plans[0], typeof plans[0]]
    expect(aldea.invoice.sections[0]!.lines.map((line) => [lineLabel(line.ref), line.amount]))
      .toEqual([['ALBARÁN 104233', 6007], ['ALBARÁN 104251', 6924]])
    expect(aldea.invoice).toMatchObject({ clientId: disaClient.id, date: '2026-11-30' })
    expect(shell.invoice.clientId).toBe(shellClient.id)
    expect(summarize(plans)).toEqual({ receipts: 3, invoices: 2, receiptsTotal: 17308, invoicesTotal: 17308 })
  })

  it('aplica el impuesto de la configuración', () => {
    const custom = settings()
    custom.defaultTax = { ...custom.defaultTax, rate: 700 }
    expect(planInvoices([receipt()], context({ settings: custom }))[0]!.totals).toMatchObject({ subtotal: 6007, tax: 420, total: 6427 })
  })

  it('añade al borrador de la misma tienda y mes; si está finalizado o es otro mes, crea otra', () => {
    const first = planInvoices([receipt()], context())[0]!
    const saved: Invoice = { ...first.invoice, number: 'G-0001' }
    const storedReceipts = [{ ...receipt(), status: 'invoiced' as const, invoiceId: saved.id }]
    const next = receipt({ number: '104251', total: 6924 })
    const [added] = planInvoices([next], context({ invoices: [saved], storedReceipts }))
    expect(added).toMatchObject({ appended: true, invoice: { id: saved.id, number: 'G-0001' }, totals: { total: 12931 } })
    const [afterIssue] = planInvoices([next], context({ invoices: [{ ...saved, status: 'issued' }], storedReceipts }))
    expect(afterIssue!.appended).toBe(false)
    const december = receipt({ number: '104900', month: '2026-12' })
    expect(planInvoices([december], context({ invoices: [saved], storedReceipts }))[0]!.appended).toBe(false)
  })

  it('deja la factura sin cliente si no se ha elegido', () => {
    const custom = settings()
    custom.fuelImport.clientIds.SHELL = null
    expect(planInvoices([receipt({ station: 'Shell Telde' })], context({ settings: custom }))[0]!.client).toBeNull()
  })

  it('genera un CSV para Excel con una fila por albarán', () => {
    const plans = planInvoices(batch(), context())
    const saved = new Map(plans.map((plan, index) => [plan.invoice.id, { ...plan.invoice, number: `G-000${index + 1}` }]))
    const rows = batchCsv(plans, saved).trim().split('\r\n')
    expect(rows[0]).toBe('\uFEFFFactura;Fecha factura;Cliente;Tienda;Albarán;Precio'.replace('\uFEFF', ''))
    expect(rows).toContain('G-0001;30/11/2026;Cliente DISA (PRUEBA);LA ALDEA;104233;60,07')
    expect(rows.at(-1)).toBe('TOTAL LOTE;2 facturas;;3 albaranes nuevos;;;173,08')
  })

  it('propone el mes anterior durante los primeros días', () => {
    expect(defaultMonth('2026-12-23')).toBe('2026-12')
    expect(defaultMonth('2027-01-07')).toBe('2026-12')
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29')
  })
})

describe('comprobaciones', () => {
  it('solo pide número, tienda y precio', () => {
    const empty = receipt({ number: '', station: '', total: null }).data
    expect(receiptIssues(empty).map((issue) => issue.message)).toEqual(['Falta el número.', 'Falta la tienda.', 'Falta el precio.'])
    expect(receiptIssues(receipt().data)).toEqual([])
    expect(receiptIssues(receipt({ total: 0 }).data)[0]!.message).toBe('El precio debe ser mayor que cero.')
    expect([...doubtfulFields(receipt({ confidence: { number: 95, station: 50, total: 95 } }).data)]).toEqual(['station'])
  })

  it('detecta la misma foto y el mismo albarán de la misma tienda', () => {
    const one = receipt({}, { fileName: 'a.png', fileHash: 'x#1' })
    const other = receipt({ number: '2' }, { fileName: 'a.png', fileHash: 'x#2' })
    const again = receipt({ number: '3' }, { fileHash: 'x#1' })
    const issues = duplicateIssues([one, other, again], [])
    expect([...issues.keys()]).toEqual([again.id])
    expect(issues.get(again.id)!.message).toBe('Es la misma imagen que «a.png».')

    const old = receipt({}, { fileName: 'antiguo.png', status: 'invoiced', invoiceId: 'f1' })
    const same = receipt({ station: 'E.S. DISA LA ALDEA', number: '0104233' })
    const elsewhere = receipt({ station: 'Arguineguín' })
    const stored = duplicateIssues([same, elsewhere], [old])
    expect(stored.get(same.id)!.message).toBe('Mismo número y tienda que ya facturado (antiguo.png).')
    expect(stored.has(elsewhere.id)).toBe(false)
  })

  it('convierte los albaranes guardados por la versión anterior', () => {
    const old = {
      ...receipt(), status: 'invoiced', invoiceId: 'f1',
      data: {
        kind: 'albaran', number: '9', date: '2026-11-03', brand: 'SHELL', station: 'Gáldar', plate: '1', lines: [], base: 1, taxes: [], total: 500,
        confidence: { kind: 95, number: 95, date: 95, brand: 95, station: 90, plate: 100, base: 0, taxes: 0, total: 95 },
      },
    } as unknown as Receipt
    const upgraded = upgradeReceipt(old)
    expect(upgraded).toMatchObject({ invoiceId: 'f1', status: 'invoiced' })
    expect(upgraded.data).toEqual({
      number: '9', station: 'SHELL Gáldar', total: 500, month: '2026-11', confidence: { number: 95, station: 90, total: 95 },
    })
    expect(upgradeReceipt(upgraded)).toBe(upgraded)
  })

  it('lee importes como enteros', () => {
    expect(parseCents('0,10')).toBe(10)
    expect(parseCents('1.234,56')).toBe(123456)
    expect(parseCents('abc')).toBeNull()
  })
})
