import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, serializeBackup } from '@/data/backup'
import * as repository from '@/data/repository'
import { defaultSettings } from '@/domain/factories'
import { testClient, testInvoice, testIssuer } from './helpers'

const series = { ...defaultSettings().series[0]!, start: 520 }

beforeEach(() => repository.replaceAll(null))

describe('facturas guardadas', () => {
  it('reserva números distintos aunque se guarde a la vez', async () => {
    const saved = await Promise.all(Array.from({ length: 10 }, () =>
      repository.saveInvoice(testInvoice([['1', 100]], { number: '0520' }), series)))
    const numbers = saved.map((invoice) => invoice.number).sort()
    expect(new Set(numbers).size).toBe(10)
    expect(numbers.at(-1)).toBe('0529')
  })
  it('rechaza un número manual duplicado y no guarda nada', async () => {
    await repository.saveInvoice(testInvoice([['1', 100]], { number: '0520' }), null)
    await expect(repository.saveInvoice(testInvoice([['2', 1]], { number: '520' }), null))
      .rejects.toThrow('Ya existe la factura 520')
    expect((await repository.loadAll()).invoices).toHaveLength(1)
  })
  it('admite el mismo número en otra serie y varios borradores sin número', async () => {
    await repository.saveInvoice(testInvoice([], { number: '1' }), null)
    await repository.saveInvoice(testInvoice([], { number: '1', seriesId: 'rectificativas' }), null)
    await repository.saveInvoice(testInvoice([]), null)
    await repository.saveInvoice(testInvoice([]), null)
    expect((await repository.loadAll()).invoices).toHaveLength(4)
  })
  it('un borrador conserva su número al volver a guardarlo', async () => {
    const first = await repository.saveInvoice(testInvoice([]), series)
    await repository.saveInvoice(testInvoice([]), series)
    expect((await repository.saveInvoice(first, series)).number).toBe('0520')
  })
  it('una factura finalizada no se puede sobrescribir ni borrar', async () => {
    const issued = await repository.saveInvoice(
      testInvoice([['1', 100]], { number: '1', status: 'issued', issuer: testIssuer() }), null)
    await expect(repository.saveInvoice({ ...issued, status: 'draft' }, null)).rejects.toThrow('finalizada')
    await expect(repository.deleteDraft(issued.id)).rejects.toThrow('finalizada')
  })
})

describe('copia de seguridad', () => {
  const sample = () => ({
    issuer: testIssuer(), settings: { ...defaultSettings(), series: [series, ...defaultSettings().series.slice(1)] },
    clients: [testClient()],
    logos: [{ id: 'l', dataUrl: 'data:image/jpeg;base64,AAAA', width: 10, height: 5 }],
    invoices: [testInvoice([['1', 15240]], { number: '0520', status: 'issued', issuer: testIssuer() }), testInvoice([['2', null]])],
  })
  it('restaura exactamente lo exportado', async () => {
    const original = sample()
    const { snapshot } = parseBackup(serializeBackup(original, '2026-01-01'))
    expect(snapshot).toEqual(original)
    await repository.replaceAll(snapshot)
    const loaded = await repository.loadAll()
    expect(loaded.invoices).toHaveLength(2)
    expect(loaded.invoices).toEqual(expect.arrayContaining(original.invoices))
    expect(loaded.clients).toEqual(original.clients)
  })
  it.each([
    ['texto suelto', 'hola'], ['otro programa', '{"app":"x"}'], ['nulo', 'null'],
    ['importe alterado', serializeBackup(sample(), '').replace('"amount": 15240', '"amount": 152.40')],
    ['sin facturas', serializeBackup(sample(), '').replace('"invoices"', '"otra"')],
    ['imagen sospechosa', serializeBackup(sample(), '').replace('data:image/jpeg', 'data:text/html')],
  ])('rechaza: %s', (_name, content) => expect(() => parseBackup(content)).toThrow(/copia/))
  it('completa una copia anterior a la importación de albaranes', () => {
    const old = sample()
    const { fuelImport: _ignored, ...settings } = { ...old.settings, series: old.settings.series.slice(0, 2) }
    const { snapshot } = parseBackup(serializeBackup({ ...old, settings: settings as typeof old.settings }, ''))
    expect(snapshot.settings.series.map((item) => item.id)).toEqual(['general', 'rectificativas', 'gasolineras'])
    expect(snapshot.settings.series[0]!.start).toBe(520)
    expect(snapshot.settings.fuelImport).toEqual({ clientIds: { DISA: null, SHELL: null }, seriesId: 'gasolineras' })
  })
  it('rechaza números repetidos', () => {
    const data = sample()
    data.invoices.push(testInvoice([], { number: '520' }))
    expect(() => parseBackup(serializeBackup(data, ''))).toThrow('dos veces')
  })
})
