import { formatAmount } from '../money'
import { formatDate } from '../periods'
import type { Invoice } from '../types'
import type { InvoicePlan } from './grouping'
import { formatLitres, formatUnitPrice } from './quantities'
import { BRAND_NAMES } from './types'

/** Excel en español abre sin preguntar un CSV con `;`, coma decimal y marca UTF-8. */
const SEPARATOR = ';'
const cell = (value: string) => (/[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
const row = (values: string[]) => values.map(cell).join(SEPARATOR)

/**
 * Resumen del lote: una fila por línea de producto de cada albarán, con la
 * factura en la que ha entrado, y al final los totales por factura y del lote.
 * `saved` trae las facturas ya guardadas, con su número definitivo.
 */
export function batchCsv(plans: readonly InvoicePlan[], saved: ReadonlyMap<string, Invoice>): string {
  const lines: string[] = [row([
    'Factura', 'Fecha factura', 'Cliente', 'Marca', 'Estación', 'Albarán', 'Fecha albarán', 'Matrícula',
    'Producto', 'Litros', 'Precio/litro', 'Importe línea', 'Base albarán', 'Impuestos albarán', 'Total albarán',
  ])]
  for (const plan of plans) {
    const invoice = saved.get(plan.invoice.id) ?? plan.invoice
    const head = [
      invoice.number || 'sin número', formatDate(invoice.date), plan.client?.name ?? '',
      BRAND_NAMES[plan.brand], plan.stationName,
    ]
    for (const receipt of plan.receipts) {
      const data = receipt.data
      const taxes = data.taxes.reduce((sum, tax) => sum + (tax.amount ?? 0), 0)
      const tail = [
        data.base === null ? '' : formatAmount(data.base),
        data.taxes.length ? formatAmount(taxes) : '',
        data.total === null ? '' : formatAmount(data.total),
      ]
      const products = data.lines.length ? data.lines : [null]
      for (const line of products) {
        lines.push(row([
          ...head, data.number, formatDate(data.date), data.plate,
          line?.product ?? '',
          line?.litres == null ? '' : formatLitres(line.litres),
          line?.unitPrice == null ? '' : formatUnitPrice(line.unitPrice),
          line?.amount == null ? '' : formatAmount(line.amount),
          ...tail,
        ]))
      }
    }
  }
  lines.push('')
  lines.push(row(['Factura', 'Estación', 'Mes', 'Albaranes', 'Subtotal', 'Impuesto', 'Total']))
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
