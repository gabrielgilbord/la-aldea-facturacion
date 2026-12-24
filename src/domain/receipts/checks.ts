import { stationId, brandOf } from './stations'
import { DOUBTFUL_BELOW, RECEIPT_FIELDS, type Receipt, type ReceiptData, type ReceiptField } from './types'

/** Impide facturar el albarán hasta corregirlo o descartarlo. */
export interface Issue {
  field: ReceiptField | 'receipt'
  message: string
}

const MISSING: Record<ReceiptField, string> = {
  number: 'Falta el número.', station: 'Falta la tienda.', total: 'Falta el precio.',
}
const isEmpty = (data: ReceiptData, field: ReceiptField) => data[field] === null || !String(data[field]).trim()

/** Campos en rojo: vacíos o con confianza baja. */
export const doubtfulFields = (data: ReceiptData): Set<ReceiptField> =>
  new Set(RECEIPT_FIELDS.filter((field) => isEmpty(data, field) || data.confidence[field] < DOUBTFUL_BELOW))

export function receiptIssues(data: ReceiptData): Issue[] {
  const issues: Issue[] = RECEIPT_FIELDS.filter((field) => isEmpty(data, field))
    .map((field) => ({ field, message: MISSING[field] }))
  if (data.total !== null && data.total <= 0) {
    issues.push({ field: 'total', message: 'El precio debe ser mayor que cero.' })
  }
  return issues
}

const numberKey = (number: string) =>
  number.replace(/[\s.-]/g, '').toUpperCase().replace(/\d+/g, (digits) => digits.replace(/^0+(?=\d)/, ''))

/** Clave de un albarán: misma tienda y mismo número. */
export function receiptKey(data: ReceiptData): string | null {
  if (!data.station.trim() || !data.number.trim()) return null
  return `${stationId(brandOf(data.station), data.station)}::${numberKey(data.number)}`
}

/**
 * Duplicados: la misma imagen subida dos veces (mismo contenido, aunque cambie
 * el nombre) o el mismo albarán de la misma tienda. Se compara con el resto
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
      result.set(receipt.id, { field: 'receipt', message: `Es la misma imagen que ${describe(sameFile)}.` })
    } else if (own && sameReceipt) {
      result.set(receipt.id, {
        field: 'number',
        message: `Mismo número y tienda que ${describe(sameReceipt)}.`,
      })
    }
    if (!sameFile) seenHash.set(receipt.fileHash, receipt)
    if (key && !sameReceipt) seenKey.set(key, receipt)
  }
  return result
}
