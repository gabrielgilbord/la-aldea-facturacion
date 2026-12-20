import { expect, it } from 'vitest'
import { previousMonth, rankCenters, rankClients, summarizeYear } from '@/domain/stats'
import { testInvoice } from './helpers'

const invoices = [
  testInvoice([['1', 100]], { date: '2025-08-01', status: 'issued', clientId: 'a' }),
  testInvoice([['2', 300]], { date: '2025-08-31', status: 'issued', clientId: 'b' }),
  testInvoice([['3', 250]], { date: '2025-01-31', status: 'issued', clientId: 'a' }),
  testInvoice([['4', 999]], { date: '2025-08-31', clientId: 'a' }),
  testInvoice([['5', 999]], { date: '2024-08-31', status: 'issued', clientId: 'b' }),
]
it('resume el año sin contar borradores como facturación', () => {
  const months = summarizeYear(invoices, 2025)
  expect(months).toHaveLength(12)
  expect(months[7]).toEqual({ month: 8, total: 400, count: 2, drafts: 1 })
  expect(months[0]!.total).toBe(250)
})
it('ordena clientes y centros por importe', () => {
  expect(rankClients(invoices, (item) => item.clientId!).map((item) => [item.name, item.total, item.count])).toEqual([['b', 1299, 2], ['a', 350, 2]])
  expect(rankCenters(invoices)[0]).toMatchObject({ name: 'NORTE', total: 1649, count: 4 })
})
it('cruza el cambio de año', () => {
  expect(previousMonth('2026-01')).toBe('2025-12')
  expect(previousMonth('2026-12')).toBe('2026-11')
})
