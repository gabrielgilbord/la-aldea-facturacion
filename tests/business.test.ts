import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { demoData } from '@/data/demo'
import * as repository from '@/data/repository'
import { BUSINESS_CLIENT_ID } from '@/domain/business'
import { MAIN_SERIES } from '@/domain/types'
import { testClient, testInvoice, testIssuer } from './helpers'

const load = async () => {
  await repository.ensureBusinessData()
  return repository.loadAll()
}

describe('datos fijos de M La Aldea', () => {
  it('un navegador nuevo arranca con el emisor, el cliente y la configuración de las facturas', async () => {
    const data = await load()
    expect(data.issuer).toMatchObject({
      name: 'Miguel Ángel Ortega Santiago', taxId: '44.321.129 - Z', address: 'Calle Vía 8014, Nº 20',
      city: 'Tamaraceite', province: 'Las Palmas', phone: '656 53 52 92',
      paymentText: 'Todos los cheques se extenderán a nombre de Miguel Ángel Ortega Santiago',
    })
    expect(data.clients).toEqual([expect.objectContaining({
      id: BUSINESS_CLIENT_ID, name: 'PRODALCA ESPAÑA S.A.U.', taxId: 'A-38013611', city: 'Las Palmas',
      paymentTerms: 'Pago Mensual', usualConcept: 'DISA / SHELL',
    })])
    const main = data.settings.series.find((item) => item.id === MAIN_SERIES)!
    expect([main.prefix, main.padding, main.start]).toEqual(['', 5, 6125])
    expect(data.settings.defaultTax).toMatchObject({ mode: 'amount', label: 'IMPUESTO SOBRE LAS VENTAS', amount: 0 })
    expect(data.settings.fuelImport).toEqual({ clientIds: { DISA: BUSINESS_CLIENT_ID, SHELL: BUSINESS_CLIENT_ID }, seriesId: MAIN_SERIES })
    expect(data.settings.defaultClientId).toBe(BUSINESS_CLIENT_ID)
  })

  it('después respeta lo que el usuario cambie', async () => {
    await repository.saveIssuer({ ...(await load()).issuer, phone: '600 000 000' })
    expect((await load()).issuer.phone).toBe('600 000 000')
  })

  it('al borrarlo todo vuelven los datos de M La Aldea', async () => {
    await repository.replaceAll(null)
    expect((await load()).issuer.name).toBe('Miguel Ángel Ortega Santiago')
  })

  it('cambia los datos de prueba de versiones anteriores por los reales', async () => {
    const demo = demoData('2026-12-21')
    demo.settings.business = false
    await repository.replaceAll(demo)
    const data = await load()
    expect(data.issuer.name).toBe('Miguel Ángel Ortega Santiago')
    expect(data.clients.map((item) => item.name)).toEqual(['PRODALCA ESPAÑA S.A.U.'])
    expect(data.invoices).toEqual([])
    expect(data.settings.demo).toBe(false)
  })

  it('con datos reales ya guardados solo añade lo que falta, sin tocar la numeración en uso', async () => {
    const settings = (await load()).settings
    settings.business = false
    settings.fuelImport.clientIds = { DISA: null, SHELL: null }
    settings.defaultClientId = null
    settings.series = settings.series.map((item) => item.id === MAIN_SERIES ? { ...item, padding: 4, start: 1 } : item)
    const client = testClient()
    await repository.replaceAll({
      issuer: testIssuer(), settings, clients: [{ ...client, taxId: 'A 38013611' }], logos: [],
      invoices: [testInvoice([['1', 100]], { number: '0520', status: 'issued' })],
    })
    const data = await load()
    expect(data.issuer.name).toBe(testIssuer().name)
    expect(data.clients).toHaveLength(1)
    expect(data.settings.fuelImport.clientIds.DISA).toBe(client.id)
    expect(data.settings.series.find((item) => item.id === MAIN_SERIES)).toMatchObject({ padding: 4, start: 1 })
    expect(data.invoices).toHaveLength(1)
  })

  it('una copia de los datos de prueba cargada a propósito no se borra', async () => {
    await repository.replaceAll(demoData('2026-12-21'))
    const data = await load()
    expect(data.settings.demo).toBe(true)
    expect(data.issuer.name).toBe('Obrador de Prueba (datos ficticios)')
  })
})
