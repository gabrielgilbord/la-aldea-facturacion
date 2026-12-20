import { monthOf, yearOf } from './periods'
import { computeTotals } from './totals'
import type { Cents, Invoice } from './types'

/** Resúmenes calculados sobre facturas finalizadas; un borrador todavía no es facturación. */
const issuedOnly = (invoices: Invoice[]) => invoices.filter((invoice) => invoice.status === 'issued')

export const sumTotals = (invoices: Invoice[]): Cents =>
  invoices.reduce((sum, invoice) => sum + computeTotals(invoice).total, 0)

export interface MonthSummary { month: number; total: Cents; count: number; drafts: number }

export function summarizeYear(invoices: Invoice[], year: number): MonthSummary[] {
  const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, total: 0, count: 0, drafts: 0 }))
  for (const invoice of invoices) {
    if (yearOf(invoice.date) !== year) continue
    const entry = months[monthOf(invoice.date) - 1]!
    if (invoice.status === 'draft') entry.drafts += 1
    else {
      entry.count += 1
      entry.total += computeTotals(invoice).total
    }
  }
  return months
}

export interface RankedItem { key: string; clientId: string | null; name: string; total: Cents; count: number }

/** Facturado por cliente, de mayor a menor. */
export function rankClients(invoices: Invoice[], nameOf: (invoice: Invoice) => string): RankedItem[] {
  const items = new Map<string, RankedItem>()
  for (const invoice of issuedOnly(invoices)) {
    const name = nameOf(invoice)
    const key = invoice.clientId ?? name
    const item = items.get(key) ?? { key, clientId: invoice.clientId, name, total: 0, count: 0 }
    item.total += computeTotals(invoice).total
    item.count += 1
    items.set(key, item)
  }
  return [...items.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es'))
}

/** Centros de trabajo de un cliente con lo facturado en sus albaranes, antes de impuestos y gastos. */
export function rankCenters(invoices: Invoice[]): RankedItem[] {
  const items = new Map<string, RankedItem>()
  for (const invoice of issuedOnly(invoices)) {
    for (const section of invoice.sections) {
      const name = section.center.trim()
      if (!name) continue
      const key = name.toLocaleUpperCase('es')
      const item = items.get(key) ?? { key, clientId: null, name, total: 0, count: 0 }
      item.total += section.lines.reduce((sum, line) => sum + (line.amount || 0), 0)
      item.count += 1
      items.set(key, item)
    }
  }
  return [...items.values()].sort((a, b) => b.total - a.total)
}

export function previousMonth(key: string): string {
  const [year, month] = key.split('-').map(Number) as [number, number]
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`
}
