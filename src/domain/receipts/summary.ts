import { formatAmount } from '../money'
import { formatDate } from '../periods'
import type { Invoice } from '../types'
import type { InvoicePlan } from './grouping'

/** Excel en español abre sin preguntar un CSV con `;`, coma decimal y marca UTF-8. */
const SEPARATOR = ';'
const cell = (value: string) => (/[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
const row = (values: string[]) => values.map(cell).join(SEPARATOR)

/**
 * Resumen del lote: una fila por albarán, con la factura en la que ha
 * entrado, y al final los totales por factura y del lote.
 * `saved` trae las facturas ya guardadas, con su número definitivo.
 */
export function batchCsv(plans: readonly InvoicePlan[], saved: ReadonlyMap<string, Invoice>): string {
  const lines: string[] = [row(['Factura', 'Fecha factura', 'Cliente', 'Tienda', 'Albarán', 'Precio'])]
  for (const plan of plans) {
    const invoice = saved.get(plan.invoice.id) ?? plan.invoice
    for (const { data } of plan.receipts) {
      lines.push(row([
        invoice.number || 'sin número', formatDate(invoice.date), plan.client?.name ?? '', plan.stationName,
        data.number, data.total === null ? '' : formatAmount(data.total),
      ]))
    }
  }
  lines.push('')
  lines.push(row(['Factura', 'Tienda', 'Mes', 'Albaranes', 'Subtotal', 'Impuesto', 'Total']))
  let total = 0
  let receipts = 0
  for (const plan of plans) {
    const invoice = saved.get(plan.invoice.id) ?? plan.invoice
    total += plan.totals.total
    receipts += plan.receipts.length
    lines.push(row([
      invoice.number || 'sin número', plan.stationName, plan.month.split('-').reverse().join('/'),
      String(plan.totals.lineCount), formatAmount(plan.totals.subtotal), formatAmount(plan.totals.tax),
      formatAmount(plan.totals.total),
    ]))
  }
  lines.push(row(['TOTAL LOTE', `${plans.length} facturas`, '', `${receipts} albaranes nuevos`, '', '', formatAmount(total)]))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
