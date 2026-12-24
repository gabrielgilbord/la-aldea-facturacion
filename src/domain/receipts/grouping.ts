import { newInvoice } from '../factories'
import { newLine, newSection } from '../lines'
import { computeTotals, isEmptyLine, type Totals } from '../totals'
import { previousMonth } from '../stats'
import type { Cents, Client, Invoice, Settings } from '../types'
import { brandOf, preferredStationName, stationId } from './stations'
import type { Brand, Receipt } from './types'

/** Una factura por tienda y mes: todos los albaranes de ese mes van como líneas. */
export interface InvoicePlan {
  key: string
  brand: Brand
  /** Nombre que se imprime en la columna de centro («TAMARACEITE», «SHELL GÁLDAR»). */
  stationName: string
  /** AAAA-MM */
  month: string
  /** Albaranes de este lote que entran en la factura. */
  receipts: Receipt[]
  /** El borrador tal como quedaría: nuevo o el existente con las líneas añadidas. */
  invoice: Invoice
  /** `true` si se añade a un borrador de una importación anterior del mismo mes y estación. */
  appended: boolean
  totals: Totals
  /** Si falta, la factura no se puede crear: hay que elegir a quién se factura esa marca. */
  client: Client | null
}

export interface PlanContext {
  settings: Settings
  clients: ReadonlyMap<string, Client>
  /** Facturas guardadas: para añadir a un borrador del mismo mes en lugar de crear otro. */
  invoices: readonly Invoice[]
  /** Albaranes ya guardados de importaciones anteriores. */
  storedReceipts: readonly Receipt[]
}

export const planKey = (station: string, month: string) => `${stationId(brandOf(station), station)}::${month}`

/** Último día del mes: la fecha de una factura mensual. */
export function lastDayOfMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number]
  const day = new Date(Date.UTC(year, number, 0)).getUTCDate()
  return `${month}-${String(day).padStart(2, '0')}`
}

/** Mes que se propone: los primeros días se suele facturar el anterior. */
export function defaultMonth(today: string): string {
  const month = today.slice(0, 7)
  return Number(today.slice(8)) <= 10 ? previousMonth(month) : month
}

const byNumber = (a: Receipt, b: Receipt) =>
  a.data.number.localeCompare(b.data.number, 'es', { numeric: true })

/**
 * Agrupa los albaranes listos para facturar. Solo recibe albaranes revisados:
 * con tienda, número y precio. La línea de la factura es
 * «ALBARÁN número» con el total del albarán, como las que se escriben a mano.
 */
export function planInvoices(receipts: readonly Receipt[], context: PlanContext): InvoicePlan[] {
  const { settings, clients, invoices, storedReceipts } = context
  const groups = new Map<string, Receipt[]>()
  for (const receipt of receipts) {
    const key = planKey(receipt.data.station, receipt.data.month)
    groups.set(key, [...(groups.get(key) ?? []), receipt])
  }

  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]))
  const plans: InvoicePlan[] = []
  for (const [key, members] of groups) {
    const sorted = [...members].sort(byNumber)
    const { station, month } = sorted[0]!.data
    const brand = brandOf(station)

    // Un borrador de una importación anterior para la misma estación y mes recibe las líneas nuevas.
    const previous = storedReceipts.filter((item) =>
      item.invoiceId && planKey(item.data.station, item.data.month) === key
      && invoiceById.get(item.invoiceId)?.status === 'draft')
    const existing = previous.length ? invoiceById.get(previous[0]!.invoiceId!)! : null

    const stationName = preferredStationName(brand, [...previous, ...sorted].map((item) => item.data.station))
    const clientId = existing?.clientId ?? settings.fuelImport.clientIds[brand]
    const client = (clientId && clients.get(clientId)) || null

    let invoice: Invoice
    if (existing) {
      invoice = structuredClone(existing)
    } else {
      invoice = newInvoice(settings, client, lastDayOfMonth(month))
      invoice.seriesId = settings.fuelImport.seriesId
      invoice.sections = [newSection(stationName)]
      invoice.sections[0]!.lines = []
    }
    const section = invoice.sections.find((item) => item.center === stationName) ?? invoice.sections[0]!
    section.center = stationName
    section.lines = [
      ...section.lines.filter((line) => !isEmptyLine(line)),
      ...sorted.map((receipt) => newLine(receipt.data.number, receipt.data.total)),
    ]
    plans.push({
      key, brand, stationName, month, receipts: sorted, invoice, appended: Boolean(existing),
      totals: computeTotals(invoice), client,
    })
  }
  return plans.sort((a, b) => a.month.localeCompare(b.month) || a.stationName.localeCompare(b.stationName, 'es'))
}

export interface BatchSummary {
  receipts: number
  invoices: number
  /** Suma de los albaranes del lote: lo que este lote añade a la facturación. */
  receiptsTotal: Cents
  /** Suma de los totales de las facturas resultantes (incluye líneas de borradores anteriores). */
  invoicesTotal: Cents
}

export function summarize(plans: readonly InvoicePlan[]): BatchSummary {
  return {
    receipts: plans.reduce((sum, plan) => sum + plan.receipts.length, 0),
    invoices: plans.length,
    receiptsTotal: plans.reduce((sum, plan) =>
      sum + plan.receipts.reduce((inner, receipt) => inner + (receipt.data.total ?? 0), 0), 0),
    invoicesTotal: plans.reduce((sum, plan) => sum + plan.totals.total, 0),
  }
}
