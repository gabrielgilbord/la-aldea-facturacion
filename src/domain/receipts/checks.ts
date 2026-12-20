import { applyRate, formatEuro } from '../money'
import { isValidDate, today } from '../periods'
import { lineAmount } from './quantities'
import { stationId } from './stations'
import { DOUBTFUL_BELOW, type HeaderField, type Receipt, type ReceiptData } from './types'

/**
 * `error` impide facturar el albarán hasta corregirlo o descartarlo.
 * `warning` se muestra, pero deja continuar: puede ser una errata del propio albarán.
 */
export interface Issue {
  /** Campo afectado (`number`, `line-0-amount`…) o `receipt` si es del documento entero. */
  field: string
  level: 'error' | 'warning'
  message: string
}

/** Lo imprescindible para facturar. Sin esto no se puede crear la línea. */
const REQUIRED: [HeaderField, string][] = [
  ['number', 'Falta el número.'],
  ['date', 'Falta la fecha.'],
  ['brand', 'Falta la marca (DISA o Shell).'],
  ['station', 'Falta la estación.'],
  ['total', 'Falta el total.'],
]

const isEmpty = (data: ReceiptData, field: HeaderField): boolean => {
  const value = data[field as keyof ReceiptData]
  return value === null || value === '' || (Array.isArray(value) && !value.length)
}

/** Diferencia aceptada por redondeos del propio albarán. */
const TOLERANCE = 1

/** Campos en rojo: vacíos o con confianza baja. */
export function doubtfulFields(data: ReceiptData): Set<string> {
  const fields = new Set<string>()
  for (const [field, confidence] of Object.entries(data.confidence) as [HeaderField, number][]) {
    if (field === 'plate' && !data.plate) continue
    if (field === 'base' && data.base === null && !data.taxes.length) continue
    if (field === 'taxes' && !data.taxes.length) continue
    if (confidence < DOUBTFUL_BELOW || (REQUIRED.some(([name]) => name === field) && isEmpty(data, field))) {
      fields.add(field)
    }
  }
  data.lines.forEach((line, index) => {
    for (const [field, confidence] of Object.entries(line.confidence)) {
      const value = line[field as keyof typeof line.confidence]
      if (confidence < DOUBTFUL_BELOW || value === null || value === '') fields.add(`line-${index}-${field}`)
    }
  })
  return fields
}

/** Comprueba un albarán por sí solo: campos obligatorios y que las cuentas cuadren. */
export function receiptIssues(data: ReceiptData, now = today()): Issue[] {
  const issues: Issue[] = []
  for (const [field, message] of REQUIRED) {
    if (isEmpty(data, field)) issues.push({ field, level: 'error', message })
  }
  if (data.date && !isValidDate(data.date)) issues.push({ field: 'date', level: 'error', message: 'La fecha no existe.' })
  else if (data.date > now) issues.push({ field: 'date', level: 'warning', message: 'La fecha es posterior a hoy.' })
  if (data.total !== null && data.total <= 0) {
    issues.push({ field: 'total', level: 'error', message: 'El total debe ser mayor que cero.' })
  }

  data.lines.forEach((line, index) => {
    if (line.litres !== null && line.unitPrice !== null && line.amount !== null) {
      const expected = lineAmount(line.litres, line.unitPrice)
      if (Math.abs(expected - line.amount) > TOLERANCE) {
        issues.push({
          field: `line-${index}-amount`, level: 'warning',
          message: `Litros × precio da ${formatEuro(expected)}, pero el importe es ${formatEuro(line.amount)}.`,
        })
      }
    }
  })

  const amounts = data.lines.map((line) => line.amount)
  const linesSum = amounts.every((value) => value !== null) && amounts.length
    ? amounts.reduce<number>((sum, value) => sum + value!, 0) : null
  const taxesSum = data.taxes.every((tax) => tax.amount !== null)
    ? data.taxes.reduce((sum, tax) => sum + tax.amount!, 0) : null

  // Las líneas suman la base si la hay; si no hay base ni impuestos, el total.
  const target = data.base ?? (data.taxes.length ? null : data.total)
  if (linesSum !== null && target !== null && Math.abs(linesSum - target) > TOLERANCE) {
    issues.push({
      field: data.base !== null ? 'base' : 'total', level: 'warning',
      message: `Las líneas suman ${formatEuro(linesSum)} y el albarán dice ${formatEuro(target)}.`,
    })
  }
  if (data.base !== null && taxesSum !== null && data.total !== null
    && Math.abs(data.base + taxesSum - data.total) > TOLERANCE) {
    issues.push({
      field: 'total', level: 'warning',
      message: `Base más impuestos da ${formatEuro(data.base + taxesSum)}, pero el total es ${formatEuro(data.total)}.`,
    })
  }
  for (const tax of data.taxes) {
    if (data.base === null || tax.rate === null || tax.amount === null) continue
    const expected = applyRate(data.base, tax.rate)
    if (Math.abs(expected - tax.amount) > TOLERANCE) {
      issues.push({
        field: 'taxes', level: 'warning',
        message: `El ${tax.label} al tipo indicado sería ${formatEuro(expected)}, no ${formatEuro(tax.amount)}.`,
      })
    }
  }
  return issues
}

const numberKey = (number: string) =>
  number.replace(/[\s.-]/g, '').toUpperCase().replace(/\d+/g, (digits) => digits.replace(/^0+(?=\d)/, ''))

/** Clave de un albarán: misma marca, misma estación y mismo número. */
export function receiptKey(data: ReceiptData): string | null {
  if (!data.brand || !data.station.trim() || !data.number.trim()) return null
  return `${stationId(data.brand, data.station)}::${data.kind}::${numberKey(data.number)}`
}

/**
 * Duplicados: la misma imagen subida dos veces (mismo contenido, aunque cambie
 * el nombre) o el mismo albarán de la misma estación. Se compara con el resto
 * del lote y con lo ya guardado; el primero que llegó no se marca.
 */
export function duplicateIssues(receipts: Receipt[], stored: Receipt[]): Map<string, Issue> {
  const result = new Map<string, Issue>()
  const live = (receipt: Receipt) => receipt.status !== 'discarded' && receipt.status !== 'failed'
  const seenHash = new Map<string, Receipt>()
  const seenKey = new Map<string, Receipt>()
  const describe = (receipt: Receipt) =>
    receipt.invoiceId ? `ya facturado (${receipt.fileName})` : `«${receipt.fileName}»`
  const ordered = [
    ...stored.filter((item) => live(item) && !receipts.some((own) => own.id === item.id)),
    ...[...receipts].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  ]
  for (const receipt of ordered) {
    if (!live(receipt)) continue
    const own = receipts.some((item) => item.id === receipt.id)
    const sameFile = seenHash.get(receipt.fileHash)
    const key = receipt.status === 'extracted' || receipt.status === 'invoiced' ? receiptKey(receipt.data) : null
    const sameReceipt = key ? seenKey.get(key) : undefined
    if (own && sameFile) {
      result.set(receipt.id, { field: 'receipt', level: 'error', message: `Es la misma imagen que ${describe(sameFile)}.` })
    } else if (own && sameReceipt) {
      result.set(receipt.id, {
        field: 'number', level: 'error',
        message: `Mismo número y estación que ${describe(sameReceipt)}.`,
      })
    }
    if (!sameFile) seenHash.set(receipt.fileHash, receipt)
    if (key && !sameReceipt) seenKey.set(key, receipt)
  }
  return result
}
