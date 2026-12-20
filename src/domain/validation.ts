import { isValidDate } from './periods'
import { allLines, isEmptyLine } from './totals'
import type { Client, Invoice, Issuer } from './types'

export interface FieldError {
  /** Coincide con el `id` del control, para poder llevar el foco hasta él. */
  field: string
  message: string
}

const invalid = (value: number | null) => value !== null && Number.isNaN(value)

/** Mínimo para guardar: nada de lo escrito puede perderse ni guardarse mal. */
export function validateDraft(invoice: Invoice): FieldError[] {
  const errors: FieldError[] = []
  if (!isValidDate(invoice.date)) errors.push({ field: 'fecha', message: 'Indica una fecha válida.' })
  for (const line of allLines(invoice)) {
    if (invalid(line.amount)) {
      errors.push({ field: `importe-${line.id}`, message: 'Importe no válido. Escríbelo así: 152,40' })
    }
  }
  if (invalid(invoice.tax.rate)) errors.push({ field: 'impuesto-valor', message: 'Porcentaje no válido. Escríbelo así: 3,5' })
  if (invalid(invoice.tax.amount)) errors.push({ field: 'impuesto-valor', message: 'Importe no válido.' })
  if (invalid(invoice.handling)) errors.push({ field: 'manipulacion', message: 'Importe no válido.' })
  if (invalid(invoice.shipping)) errors.push({ field: 'envio', message: 'Importe no válido.' })
  for (const item of invoice.adjustments) {
    if (invalid(item.amount) || invalid(item.rate)) {
      errors.push({ field: `ajuste-${item.id}`, message: 'Valor no válido.' })
    }
  }
  return errors
}

export function validateIssue(invoice: Invoice, issuer: Issuer): FieldError[] {
  const errors: FieldError[] = []
  if (!invoice.client?.name.trim()) errors.push({ field: 'cliente', message: 'Elige un cliente.' })
  if (!invoice.number.trim()) errors.push({ field: 'numero', message: 'Escribe el número de factura.' })
  errors.push(...validateDraft(invoice))

  const lines = allLines(invoice).filter((line) => !isEmptyLine(line))
  if (!lines.length) {
    const first = allLines(invoice)[0]
    errors.push({ field: first ? `ref-${first.id}` : 'lineas', message: 'Añade al menos un albarán con su importe.' })
  }
  for (const line of lines) {
    if (!line.ref.trim()) errors.push({ field: `ref-${line.id}`, message: 'Falta la referencia del albarán.' })
    if (line.amount === null) errors.push({ field: `importe-${line.id}`, message: 'Falta el importe.' })
  }

  const { tax } = invoice
  if (tax.mode === 'pending') {
    errors.push({ field: 'impuesto-modo', message: 'Elige cómo se aplica el impuesto antes de finalizar.' })
  }
  if ((tax.mode === 'percent' && tax.rate === null) || (tax.mode === 'amount' && tax.amount === null)) {
    errors.push({ field: 'impuesto-valor', message: 'Indica el valor del impuesto. Si es cero, escribe 0.' })
  }
  if ((tax.mode === 'percent' || tax.mode === 'amount') && !tax.label.trim()) {
    errors.push({ field: 'impuesto-nombre', message: 'Escribe el nombre del impuesto.' })
  }
  for (const item of invoice.adjustments) {
    const value = item.mode === 'percent' ? item.rate : item.amount
    if (!item.label.trim() || value === null) {
      errors.push({ field: `ajuste-${item.id}`, message: 'Completa el nombre y el valor del ajuste, o elimínalo.' })
    }
  }
  if (!issuer.name.trim() || !issuer.taxId.trim()) {
    errors.push({ field: 'emisor', message: 'Faltan tu nombre o tu identificador fiscal en Ajustes.' })
  }
  return errors
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateEmail(email: string): string | null {
  return !email.trim() || emailPattern.test(email.trim())
    ? null
    : 'Revisa el correo: debe tener la forma nombre@dominio.es'
}

export function validateClient(client: Client): FieldError[] {
  const errors: FieldError[] = []
  if (!client.name.trim()) errors.push({ field: 'cliente-nombre', message: 'Escribe el nombre o la razón social.' })
  const email = validateEmail(client.email)
  if (email) errors.push({ field: 'cliente-correo', message: email })
  return errors
}
