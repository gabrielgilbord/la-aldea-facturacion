import { applyClient, defaultSettings, emptyClient, emptyIssuer, newInvoice } from '@/domain/factories'
import { nowIso } from '@/domain/ids'
import { newLine } from '@/domain/lines'
import { formatNumber } from '@/domain/numbering'
import type { Client, Invoice, Issuer } from '@/domain/types'
import type { Snapshot } from './repository'

/** Todo es inventado: nombres con «prueba», NIF con ceros y correos de example.com. */

const demoClient = (changes: Partial<Client>): Client => ({
  ...emptyClient(), address: 'Calle Inventada, 12', postalCode: '00000', city: 'Villaprueba',
  province: 'Provincia Ficticia', country: 'España', ...changes,
})

export function demoData(today: string): Snapshot {
  const issuer: Issuer = {
    ...emptyIssuer(), name: 'Obrador de Prueba (datos ficticios)', taxId: '00000000T',
    address: 'Plaza Imaginaria, 3', postalCode: '00000', city: 'Villaprueba', province: 'Provincia Ficticia',
    phone: '000 000 000', email: 'obrador@example.com',
    paymentText: 'Documento de prueba sin validez. Aquí irán tus instrucciones de pago.',
  }
  const clients = [
    demoClient({
      name: 'Distribuciones Prueba, S.L.', taxId: 'B00000001', paymentTerms: 'Pago mensual',
      usualReference: 'TIENDA NORTE', usualConcept: 'GRUPO PRUEBA', usualCenter: 'NORTE', favorite: true,
      email: 'compras@example.com',
    }),
    demoClient({ name: 'Cafetería Ejemplo', taxId: 'B00000002', paymentTerms: 'Pago a 30 días', address: 'Paseo Ficticio, 8' }),
    demoClient({
      name: 'Hotel Imaginario, S.A.', taxId: 'A00000003', paymentTerms: 'Pago mensual',
      usualConcept: 'RESTAURACIÓN', usualCenter: 'COCINA CENTRAL',
    }),
  ]
  const settings = defaultSettings()
  settings.demo = true
  settings.business = true
  settings.defaultClientId = clients[0]!.id
  settings.defaultTax = { ...settings.defaultTax, mode: 'amount', amount: 0 }
  settings.series[0]!.start = 101

  const [year, month] = today.split('-').map(Number) as [number, number]
  const monthsAgo = (count: number, day: number) => {
    const date = new Date(Date.UTC(year, month - 1 - count, day))
    return date.toISOString().slice(0, 10)
  }
  const plan: [string, number, [string, number][]][] = [
    [monthsAgo(13, 28), 0, [['701', 4250], ['702/703', 11890]]],
    [monthsAgo(13, 28), 2, [['1180', 32015]]],
    [monthsAgo(9, 27), 0, [['712', 18400], ['715', 9620]]],
    [monthsAgo(8, 27), 2, [['1188', 51240]]],
    [monthsAgo(7, 27), 1, [['0290', 14310], ['0296', 6075]]],
    [monthsAgo(6, 27), 0, [['731', 22980], ['733/734', 15565]]],
    [monthsAgo(5, 27), 2, [['1194', 47900], ['1196', 12035]]],
    [monthsAgo(4, 27), 0, [['742', 26350]]],
    [monthsAgo(3, 27), 1, [['0305', 11725], ['0309', 8840]]],
    [monthsAgo(3, 27), 2, [['1199', 63310]]],
    [monthsAgo(2, 27), 0, [['761/762', 15240], ['0801', 1850], ['0827', 3165], ['0833', 2190]]],
    [monthsAgo(2, 27), 1, [['0361', 6420]]],
    [monthsAgo(1, 26), 0, [['0402', 8815], ['0417', 2790], ['0431', 14050]]],
    [monthsAgo(1, 26), 2, [['1203', 41200], ['1217', 38875]]],
    [monthsAgo(0, 1), 1, [['0455', 7310], ['0460', 1995]]],
    [monthsAgo(0, 1), 2, [['1225', 29450], ['1228', 18260]]],
    [monthsAgo(0, 1), 0, [['0471', 12640], ['0476', 8815]]],
  ]
  const invoices = plan.map(([date, client, lines], index): Invoice => {
    const invoice = newInvoice(settings, null, date)
    applyClient(invoice, clients[client]!)
    invoice.sections[0]!.lines = lines.map(([ref, amount]) => newLine(ref, amount))
    invoice.number = formatNumber(settings.series[0]!, 101 + index)
    if (index < plan.length - 2) Object.assign(invoice, { status: 'issued', issuer, issuedAt: nowIso() })
    return invoice
  })
  return { issuer, settings, clients, logos: [], invoices }
}
