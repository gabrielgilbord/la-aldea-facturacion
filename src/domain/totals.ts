import { applyRate } from './money'
import type { Adjustment, Cents, Invoice, InvoiceLine, TaxConfig } from './types'

export interface Totals {
  subtotal: Cents
  tax: Cents
  charges: Cents
  adjustments: { id: string; label: string; amount: Cents }[]
  total: Cents
  lineCount: number
}

export type TotalsInput = Pick<
  Invoice,
  'sections' | 'tax' | 'handling' | 'shipping' | 'adjustments'
>

/** Un importe vacío o mal escrito nunca entra en una suma. */
const usable = (value: number | null): number =>
  value !== null && Number.isFinite(value) ? value : 0

export const isEmptyLine = (line: InvoiceLine): boolean => !line.ref.trim() && line.amount === null

export function allLines(invoice: Pick<Invoice, 'sections'>): InvoiceLine[] {
  return invoice.sections.flatMap((section) => section.lines)
}

function taxAmount(tax: TaxConfig, subtotal: Cents, charges: Cents): Cents {
  if (tax.mode === 'amount') return usable(tax.amount)
  if (tax.mode !== 'percent') return 0
  return applyRate(subtotal + (tax.includeCharges ? charges : 0), usable(tax.rate))
}

const adjustmentAmount = (item: Adjustment, subtotal: Cents): Cents =>
  item.mode === 'amount' ? usable(item.amount) : applyRate(subtotal, usable(item.rate))

/** Único lugar donde se calculan importes: lo usan el formulario, los listados y el PDF. */
export function computeTotals(invoice: TotalsInput): Totals {
  const lines = allLines(invoice).filter((line) => !isEmptyLine(line))
  const subtotal = lines.reduce((sum, line) => sum + usable(line.amount), 0)
  const charges = usable(invoice.handling) + usable(invoice.shipping)
  const tax = taxAmount(invoice.tax, subtotal, charges)
  const adjustments = invoice.adjustments.map((item) => ({
    id: item.id,
    label: item.label,
    amount: adjustmentAmount(item, subtotal),
  }))
  const total = subtotal + tax + charges + adjustments.reduce((sum, item) => sum + item.amount, 0)
  return { subtotal, tax, charges, adjustments, total, lineCount: lines.length }
}
