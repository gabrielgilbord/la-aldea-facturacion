import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { describe, expect, it } from 'vitest'
import { DB_NAME } from '@/data/db'
import * as repository from '@/data/repository'
import { completeSettings } from '@/domain/factories'
import { numberKey } from '@/domain/numbering'
import type { Receipt } from '@/domain/receipts/types'
import { testInvoice } from './helpers'

const receipt = (id: string, number: string): Receipt => ({
  id, batchId: 'lote', fileName: `${id}.png`, fileType: 'image/png', fileHash: `h-${id}`, status: 'extracted',
  error: '', rawText: '', method: 'ocr', invoiceId: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '',
  data: {
    kind: 'albaran', number, date: '2026-11-03', brand: 'DISA', station: 'La Aldea', plate: '', lines: [],
    base: null, taxes: [], total: 6007,
    confidence: { kind: 95, number: 95, date: 95, brand: 95, station: 90, plate: 100, base: 0, taxes: 0, total: 95 },
  },
})

describe('base de datos con albaranes', () => {
  // Va primero: crea la base con la estructura de la versión 1, la que ya tienen los usuarios.
  it('al actualizar desde la versión anterior conserva las facturas y la configuración', async () => {
    const old = await openDB(DB_NAME, 1, {
      upgrade(db) {
        db.createObjectStore('config')
        db.createObjectStore('clients', { keyPath: 'id' })
        db.createObjectStore('logos', { keyPath: 'id' })
        db.createObjectStore('invoices', { keyPath: 'id' }).createIndex('numberKey', 'numberKey', { unique: true })
      },
    })
    const invoice = testInvoice([['77', 1000]], { number: '0520', status: 'issued' })
    const oldSettings = { ...completeSettings(undefined), series: completeSettings(undefined).series.slice(0, 2) }
    delete (oldSettings as Partial<typeof oldSettings>).fuelImport
    await old.put('invoices', { ...invoice, numberKey: numberKey(invoice.seriesId, invoice.number) })
    await old.put('config', oldSettings, 'settings')
    old.close()

    const loaded = await repository.loadAll()
    expect(loaded.invoices).toEqual([invoice])
    expect(loaded.settings.series.map((item) => item.id)).toEqual(['general', 'rectificativas', 'gasolineras'])
    expect(loaded.settings.fuelImport.seriesId).toBe('gasolineras')
    expect(await repository.loadReceipts()).toEqual([])
  })

  it('guarda el albarán con su imagen y no carga la imagen al listar', async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer
    await repository.saveReceipt(receipt('a', '1'), { id: 'a', type: 'image/png', bytes })
    const [listed] = await repository.loadReceipts()
    expect(listed).toMatchObject({ id: 'a', data: { number: '1' } })
    expect(listed).not.toHaveProperty('bytes')
    const file = await repository.loadReceiptFile('a')
    expect(new Uint8Array(file!.bytes)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('crea la factura y marca los albaranes en la misma operación, con el siguiente número de la serie', async () => {
    const series = completeSettings(undefined).series.find((item) => item.id === 'gasolineras')!
    const first = testInvoice([['1', 6007]], { seriesId: 'gasolineras' })
    const result = await repository.saveInvoiceWithReceipts(first, series, [receipt('a', '1')])
    expect(result.invoice.number).toBe('G-0001')
    expect(result.receipts[0]).toMatchObject({ status: 'invoiced', invoiceId: first.id })
    const second = await repository.saveInvoiceWithReceipts(
      testInvoice([['2', 100]], { seriesId: 'gasolineras' }), series, [receipt('b', '2')])
    expect(second.invoice.number).toBe('G-0002')
    const stored = await repository.loadReceipts()
    expect(stored.find((item) => item.id === 'a')?.invoiceId).toBe(first.id)
  })

  it('si la factura no se puede guardar, los albaranes no quedan marcados', async () => {
    const issued = await repository.saveInvoice(testInvoice([['9', 1]], { number: '9', status: 'issued' }), null)
    await repository.saveReceipt(receipt('c', '3'))
    await expect(repository.saveInvoiceWithReceipts({ ...issued, status: 'draft' }, null, [receipt('c', '3')]))
      .rejects.toThrow('finalizada')
    expect((await repository.loadReceipts()).find((item) => item.id === 'c')).toMatchObject({ status: 'extracted', invoiceId: null })
  })

  it('no deja borrar un albarán que ya está en una factura', async () => {
    await expect(repository.deleteReceipt('a')).rejects.toThrow('ya está en una factura')
    await repository.deleteReceipt('c')
    expect(await repository.loadReceiptFile('c')).toBeNull()
    expect((await repository.loadReceipts()).some((item) => item.id === 'c')).toBe(false)
  })
  it('al borrar el borrador, sus albaranes se liberan para poder subirlos otra vez', async () => {
    const draft = testInvoice([['5', 500]], { seriesId: 'gasolineras' })
    const series = completeSettings(undefined).series.find((item) => item.id === 'gasolineras')!
    const saved = await repository.saveInvoiceWithReceipts(draft, series, [receipt('d', '5')])
    await repository.deleteDraft(saved.invoice.id)
    const stored = await repository.loadReceipts()
    expect(stored.find((item) => item.id === 'd')).toMatchObject({ status: 'discarded', invoiceId: null })
    expect(stored.find((item) => item.id === 'a')).toMatchObject({ status: 'invoiced' })
  })
})
