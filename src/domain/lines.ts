import { newId } from './ids'
import { parseAmount } from './money'
import { allLines } from './totals'
import type { Invoice, InvoiceLine, InvoiceSection } from './types'

export const LINE_PREFIX = 'ALBARÁN'

export const newLine = (ref = '', amount: number | null = null): InvoiceLine => ({
  id: newId(),
  ref,
  amount,
})

export const newSection = (center = ''): InvoiceSection => ({
  id: newId(),
  center,
  lines: [newLine()],
})

/** Quita la palabra «albarán» si alguien la escribe o la pega: el documento ya la añade. */
export function cleanRef(ref: string): string {
  return ref
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^albar[aá]n(?:es)?(?:\s*(?:n[.ºo°]*\s*)?[:#]?\s+|$)/iu, '')
    .trim()
}

export const lineLabel = (ref: string): string => {
  const clean = cleanRef(ref)
  return clean ? `${LINE_PREFIX} ${clean}` : ''
}

/**
 * Interpreta filas copiadas de una hoja de cálculo o de un texto:
 * referencia y, al final, importe. Devuelve `null` si no parece una lista.
 */
export function parsePastedLines(text: string): InvoiceLine[] | null {
  const rows = text.split(/\r?\n/).filter((row) => row.trim())
  if (!rows.length || (rows.length === 1 && !rows[0]!.includes('\t'))) return null
  return rows.map((row) => {
    const cells = row.includes('\t') ? row.split('\t') : row.split(/;|\s{2,}/)
    const filled = cells.map((cell) => cell.trim()).filter(Boolean)
    if (filled.length < 2) {
      const match = /^(.+?)\s+(-?[\d.,]+)\s*€?$/.exec(row.trim())
      if (!match) return newLine(cleanRef(row))
      filled.splice(0, filled.length, match[1]!, match[2]!)
    }
    const amount = parseAmount(filled.at(-1)!)
    if (amount === null || Number.isNaN(amount)) return newLine(cleanRef(filled.join(' ')))
    return newLine(cleanRef(filled.slice(0, -1).join(' ')), amount)
  })
}

const refKey = (ref: string) => cleanRef(ref).toLocaleUpperCase('es')

/** Albaranes de esta factura que ya figuran en otra del mismo cliente, o repetidos en ella. */
export function findRepeatedRefs(invoice: Invoice, others: Invoice[]): Map<string, string> {
  const seen = new Map<string, string>()
  if (invoice.clientId) {
    for (const other of others) {
      // Una rectificativa repite a propósito los albaranes de la original.
      if (other.id === invoice.id || other.clientId !== invoice.clientId || other.rectifies) continue
      if (other.id === invoice.rectifies?.invoiceId) continue
      for (const line of allLines(other)) {
        const key = refKey(line.ref)
        if (key) seen.set(key, other.number || 'sin número')
      }
    }
  }
  const result = new Map<string, string>()
  const own = new Set<string>()
  for (const line of allLines(invoice)) {
    const key = refKey(line.ref)
    if (!key) continue
    if (own.has(key)) result.set(line.id, 'Repetido en esta factura')
    else if (seen.has(key)) result.set(line.id, `Ya está en la factura ${seen.get(key)}`)
    own.add(key)
  }
  return result
}
