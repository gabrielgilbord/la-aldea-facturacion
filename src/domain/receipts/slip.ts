import { formatEuro } from '../money'
import type { Cents } from '../types'
import { parseCents } from './quantities'
import type { Box } from './split'
import { matchKnownStation, stationKey } from './stations'
import { RECEIPT_FIELDS, type Confidence, type ReceiptField, type ReceiptReading } from './types'

/**
 * Lo que devuelve la IA de cada albarán. Los importes llegan como texto, tal
 * como están escritos: aquí se convierten y se comprueban las cuentas.
 */
export interface SlipLine { quantity: string; concept: string; price: string; amount: string }
export interface Slip {
  number: string
  store: string
  /** Vacío si el albarán no lleva total escrito. */
  total: string
  lines: SlipLine[]
  /** Datos que la IA no ve claros. */
  unsure: ReceiptField[]
  box: Box
}
export interface SlipPhoto { slips: Slip[]; cutOff: number }

export class SlipError extends Error {}

/** «E.S. DISA Shell Gáldar» → «Shell Gáldar»; «Disa Sebadal» → «Sebadal». */
const cleanStore = (store: string) => store.replace(/^E\.?\s?S\.?\s+/i, '').replace(/^DISA\s+(?=\S)/i, '').trim()

/** La respuesta viene de fuera: se comprueba campo a campo antes de usarla. */
export function readSlips(json: string): SlipPhoto {
  const bad = () => new SlipError('La respuesta de la IA no se entiende. Vuelve a intentarlo.')
  const record = (value: unknown) => {
    if (typeof value !== 'object' || value === null) throw bad()
    return value as Record<string, unknown>
  }
  const list = (value: unknown) => {
    if (!Array.isArray(value)) throw bad()
    return value as unknown[]
  }
  const text = (value: unknown) => {
    if (typeof value !== 'string') throw bad()
    return value.replace(/\s+/g, ' ').trim()
  }
  const number = (value: unknown) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw bad()
    return value
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw bad()
  }
  const root = record(parsed)
  return {
    cutOff: Math.max(0, number(root.cutOff)),
    slips: list(root.slips).map((value): Slip => {
      const item = record(value)
      const box = record(item.box)
      return {
        number: text(item.number), store: cleanStore(text(item.store)), total: text(item.total),
        lines: list(item.lines ?? []).map((entry) => {
          const line = record(entry)
          return { quantity: text(line.quantity), concept: text(line.concept), price: text(line.price), amount: text(line.amount) }
        }),
        unsure: RECEIPT_FIELDS.filter((field) => list(item.unsure).includes(field)),
        box: { x0: number(box.x0), y0: number(box.y0), x1: number(box.x1), y1: number(box.y1) },
      }
    })
    // A veces añade un albarán en blanco por un trozo de papel del borde.
    .filter((slip) => slip.number || slip.total || slip.lines.length),
  }
}

/** `7'00`, `7,00 €` y `7.00` son lo mismo; en los albaranes el decimal va con apóstrofo. */
export const slipCents = (text: string): Cents | null =>
  (text.trim() ? parseCents(text.replace(/[€\s]/g, '').replace(/['’´`]/g, ',')) : null)

const SURE: Confidence = 95
const UNSURE: Confidence = 60

/** Suma de las líneas, o nada si alguna no se lee. */
function linesTotal(slip: Slip): Cents | null {
  const amounts = slip.lines.map((line) => slipCents(line.amount))
  return amounts.length && amounts.every((amount) => amount !== null) ? amounts.reduce((sum, amount) => sum! + amount!, 0) : null
}
const sameNumber = (a: string, b: string) => a.replace(/\W/g, '').toUpperCase() === b.replace(/\W/g, '').toUpperCase()

/** De lo leído en un recorte, el albarán que se buscaba: en el margen puede asomar el de al lado. */
export function pickSlip(slips: readonly Slip[], wanted: Slip): Slip | null {
  const area = ({ box }: Slip) => (box.x1 - box.x0) * (box.y1 - box.y0)
  return slips.find((slip) => sameNumber(slip.number, wanted.number)) ?? [...slips].sort((a, b) => area(b) - area(a))[0] ?? null
}

/**
 * Junta las dos lecturas de cada albarán: la de la foto entera y la del recorte
 * ampliado, que es la buena. Donde no coinciden se marca para revisar, salvo que
 * las cuentas del propio papel confirmen el total.
 */
export function combineReadings(pairs: readonly { first: Slip; close: Slip | null }[]): Slip[] {
  const votes = new Map<string, number>()
  for (const { first, close } of pairs) {
    for (const slip of [first, close]) {
      const key = slip && stationKey(slip.store) && slip.store.toLocaleUpperCase('es')
      if (key) votes.set(key, (votes.get(key) ?? 0) + 1)
    }
  }
  const support = (store: string) => votes.get(store.toLocaleUpperCase('es')) ?? 0
  return pairs.map(({ first, close }) => {
    if (!close) return { ...first, unsure: [...RECEIPT_FIELDS] }
    const unsure = new Set(close.unsure)
    if (!sameNumber(first.number, close.number)) unsure.add('number')
    // Un nombre con una letra cambiada crearía otra tienda: gana el que más se repite en la foto.
    const store = support(first.store) > support(close.store) ? first.store : close.store
    if (stationKey(first.store) !== stationKey(close.store) && support(store) < 3) unsure.add('station')
    const total = slipCents(close.total)
    const before = slipCents(first.total)
    const sum = linesTotal(close)
    if (total !== before && total !== sum) unsure.add('total')
    // Si la otra lectura coincide con la suma, es la buena; aun así queda marcada.
    const written = total !== before && before !== null && before === sum ? first.total : close.total
    return { ...close, store, total: written, unsure: [...unsure], box: first.box }
  })
}

/** Pasa a los tres datos que se facturan y apunta las cuentas que no cuadran. */
export function interpretSlip(slip: Slip, known: readonly string[] = []): { reading: ReceiptReading; notes: string[] } {
  const notes: string[] = []
  const amounts = slip.lines.map((line) => slipCents(line.amount))
  const summed = linesTotal(slip)
  const complete = summed !== null
  const sum = summed ?? 0
  const written = slipCents(slip.total)

  // Las líneas con el mismo error se juntan en un solo aviso.
  // Solo se avisa si otra línea confirma el precio: suelto, puede ser un 3,15 leído como 3,50.
  const rows = slip.lines.map((line, index) => ({
    line, price: slipCents(line.price), amount: amounts[index] ?? null, quantity: /^\d{1,4}$/.test(line.quantity) ? Number(line.quantity) : null,
  }))
  const confirmed = new Set(rows.filter((row) => row.price && row.quantity && row.quantity * row.price === row.amount).map((row) => row.price))
  const wrong = new Map<string, string[]>()
  for (const [index, { line, price, amount, quantity }] of rows.entries()) {
    if (!price || !quantity || amount === null || !confirmed.has(price)) continue
    const expected = quantity * price
    // Si el importe es un múltiplo exacto del precio, lo mal leído es la cantidad (un 4 por un 9).
    if (amount % price === 0) continue
    const message = `${line.quantity} × ${formatEuro(price)} son ${formatEuro(expected)}, y se lee ${formatEuro(amount)}`
    wrong.set(message, [...(wrong.get(message) ?? []), line.concept || `Línea ${index + 1}`])
  }
  for (const [message, concepts] of wrong) notes.push(`${concepts.join(', ')}: ${message}. Compruébalo con la foto.`)
  const mismatch = written !== null && complete && written !== sum
  if (mismatch) notes.push(`Las líneas suman ${formatEuro(sum)} y el total escrito es ${formatEuro(written)}.`)
  const total = written ?? (complete && !slip.total ? sum : null)
  if (written === null && total !== null) notes.push('No lleva total escrito: es la suma de sus líneas.')

  const match = matchKnownStation(slip.store, known)
  const confidence = (field: ReceiptField, present: boolean): Confidence =>
    (!present ? 0 : slip.unsure.includes(field) ? UNSURE : SURE)
  return {
    notes,
    reading: {
      number: slip.number, station: match?.name ?? slip.store, total,
      confidence: {
        number: confidence('number', Boolean(slip.number)),
        // Un nombre parecido a uno conocido, pero no igual, se comprueba.
        station: match && !match.exact ? UNSURE : confidence('station', Boolean(slip.store)),
        total: mismatch ? UNSURE : confidence('total', total !== null),
      },
    },
  }
}
