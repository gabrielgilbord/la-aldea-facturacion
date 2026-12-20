import { isValidDate } from '../periods'
import { parseCents, parseLitres, parsePercent, parseUnitPrice } from './quantities'
import { schemaErrors } from './schema'
import type { Brand, Confidence, DocumentKind, ReceiptData, ReceiptLine, ReceiptTax } from './types'

/** Una palabra leída y lo seguro que está el lector de ella (0-100). */
export interface ReadWord { text: string; confidence: Confidence }
export interface ReadLine { words: ReadWord[] }

/**
 * Texto de un documento, venga del OCR o de la capa de texto de un PDF.
 * En un PDF con texto, cada palabra llega con confianza alta.
 */
export interface ReadText { lines: ReadLine[] }

export class ExtractionError extends Error {}

const NUMBER = String.raw`-?\d{1,3}(?:\.\d{3})*(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?`
const PRODUCT = /\b(GAS[OÓ]LEO|GASOIL|DI[EÉ]SEL|SIN\s*PLOMO|S\/?\s*PLOMO|GASOLINA|ADBLUE|AD\s*BLUE|BIODI[EÉ]SEL|V-?\s*POWER|FUELSAVE|EFITEC|SP\s*9[58]|G\.?\s*A\b)/i

const lineText = (line: ReadLine) => line.words.map((word) => word.text).join(' ')
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase()

/** Confianza de un trozo de texto: la de la palabra menos segura que lo forma. */
function confidenceOf(line: ReadLine, fragment: string): Confidence {
  const pieces = fragment.split(/\s+/).filter(Boolean)
  const scores = pieces.map((piece) => {
    const word = line.words.find((item) => item.text.includes(piece) || piece.includes(item.text))
    return word?.confidence ?? 0
  })
  return scores.length ? Math.round(Math.min(...scores)) : 0
}

interface Found { value: string; line: ReadLine; confidence: Confidence }

/** Primera línea que cumple el patrón; devuelve el grupo `group`. */
function find(lines: ReadLine[], pattern: RegExp, group = 1, from: 'first' | 'last' = 'first'): Found | null {
  const ordered = from === 'first' ? lines : [...lines].reverse()
  for (const line of ordered) {
    const match = pattern.exec(fold(lineText(line)))
    const raw = match?.[group]
    if (!raw) continue
    // El patrón se aplica al texto sin tildes; se recupera el original por posición.
    const original = lineText(line)
    const start = match.index + match[0].indexOf(raw)
    const value = original.slice(start, start + raw.length).trim()
    return { value, line, confidence: confidenceOf(line, value) }
  }
  return null
}

function readDate(lines: ReadLine[]): Found & { iso: string } | null {
  const pattern = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/
  const labelled = lines.filter((line) => /FECHA|F\.\s*EMISION/.test(fold(lineText(line))))
  for (const line of [...labelled, ...lines]) {
    const match = pattern.exec(lineText(line))
    if (!match) continue
    const year = match[3]!.length === 2 ? `20${match[3]}` : match[3]!
    const iso = `${year}-${match[2]!.padStart(2, '0')}-${match[1]!.padStart(2, '0')}`
    if (!isValidDate(iso)) continue
    return { value: match[0], iso, line, confidence: confidenceOf(line, match[0]) }
  }
  return null
}

function readBrand(lines: ReadLine[]): { brand: Brand | null; confidence: Confidence } {
  const disa = find(lines, /\b(DISA)\b/)
  const shell = find(lines, /\b(SHELL)\b/)
  if (disa && shell) return { brand: null, confidence: 0 }
  if (disa) return { brand: 'DISA', confidence: disa.confidence }
  if (shell) return { brand: 'SHELL', confidence: shell.confidence }
  return { brand: null, confidence: 0 }
}

/**
 * Nombre de la estación: la línea que dice «estación de servicio», «E.S.»,
 * «área de servicio» o «gasolinera». Es una deducción, así que la confianza
 * nunca pasa de 90 y basta un carácter dudoso para que se marque en rojo.
 */
function readStation(lines: ReadLine[]): Found | null {
  const found = find(lines, /((?:ESTACION(?:ES)?\s+DE\s+SERVICIO|AREA\s+DE\s+SERVICIO|GASOLINERA|\bE\s*\.\s*S\s*\.|\bEE\s*\.\s*SS\s*\.).*)$/)
  return found && { ...found, confidence: Math.min(found.confidence, 90) }
}

/** Números al final de una línea de producto: litros, precio e importe. */
function readProductLine(line: ReadLine): ReceiptLine | null {
  const text = lineText(line)
  const product = PRODUCT.exec(fold(text))
  if (!product) return null
  const after = product.index + product[0].length
  // Solo cuentan los números con decimales: «SIN PLOMO 95» lleva un número que es del nombre.
  const decimals = [...text.slice(after).matchAll(new RegExp(String.raw`(?:^|\s)(${NUMBER})(?=\s|$)`, 'g'))]
    .map((match) => ({ value: match[1]!, index: after + match.index + match[0].indexOf(match[1]!) }))
    .filter((item) => /[.,]\d+$/.test(item.value))
  const name = text.slice(0, decimals[0]?.index ?? text.length).trim().replace(/\s+/g, ' ')
  let litres: string | undefined
  let price: string | undefined
  let amount: string | undefined
  // El precio por litro lleva tres decimales y empieza por una sola cifra; el importe, dos decimales.
  const values = decimals.map((item) => item.value)
  const priceIndex = values.findIndex((value) => /^\d[.,]\d{3}$/.test(value))
  if (priceIndex >= 0) {
    price = values[priceIndex]
    litres = values[priceIndex - 1]
    amount = values[priceIndex + 1]
  } else if (values.length >= 2) {
    litres = values[0]
    amount = values.at(-1)
  }
  if (amount && !/[.,]\d{2}$/.test(amount)) amount = undefined
  const conf = (value: string | undefined) => (value ? confidenceOf(line, value) : 0)
  return {
    product: name,
    litres: litres ? parseLitres(litres) : null,
    unitPrice: price ? parseUnitPrice(price) : null,
    amount: amount ? parseCents(amount) : null,
    confidence: { product: confidenceOf(line, name), litres: conf(litres), unitPrice: conf(price), amount: conf(amount) },
  }
}

/** Formato en columna: «LITROS: 45,20», «PRECIO: 1,329», «IMPORTE: 60,07» en líneas sueltas. */
function readLabelledLine(lines: ReadLine[]): ReceiptLine | null {
  const litres = find(lines, new RegExp(String.raw`\b(?:LITROS|LTS?|CANTIDAD)\b\.?\s*:?\s*(${NUMBER})`))
  const price = find(lines, new RegExp(String.raw`\b(?:PRECIO|P\.?\s*U(?:NIT)?)\b[^0-9]*(${NUMBER})`))
  if (!litres && !price) return null
  const product = lines.map((line) => PRODUCT.exec(fold(lineText(line)))?.[0]).find(Boolean) ?? ''
  const amount = find(lines, new RegExp(String.raw`\bIMPORTE\b\s*:?\s*(${NUMBER})`))
  return {
    product,
    litres: litres ? parseLitres(litres.value) : null,
    unitPrice: price ? parseUnitPrice(price.value) : null,
    amount: amount ? parseCents(amount.value) : null,
    confidence: {
      product: product ? 80 : 0,
      litres: litres?.confidence ?? 0, unitPrice: price?.confidence ?? 0, amount: amount?.confidence ?? 0,
    },
  }
}

function readTaxes(lines: ReadLine[]): { taxes: ReceiptTax[]; confidence: Confidence } {
  const taxes: ReceiptTax[] = []
  let confidence = 100
  const pattern = new RegExp(String.raw`\b(IGIC|IVA|I\.G\.I\.C\.|I\.V\.A\.)\b\s*\(?\s*(${NUMBER})?\s*%?\s*\)?\s*:?\s*(${NUMBER})?\s*(?:EUR|€)?\s*$`)
  for (const line of lines) {
    const text = lineText(line)
    const match = pattern.exec(fold(text))
    if (!match) continue
    const label = match[1]!.replace(/\./g, '')
    const rate = match[2] ? parsePercent(match[2]) : null
    const amount = match[3] && /[.,]\d{2}$/.test(match[3]) ? parseCents(match[3]) : null
    taxes.push({ label, rate, amount })
    confidence = Math.min(confidence, confidenceOf(line, [match[2], match[3]].filter(Boolean).join(' ')), amount === null ? 0 : 100)
  }
  return { taxes, confidence: taxes.length ? confidence : 0 }
}

/**
 * Convierte el texto leído en los campos de un albarán. No inventa nada: lo que
 * no se encuentra queda vacío y con confianza 0, para que se marque al revisar.
 */
export function parseReceiptText(read: ReadText): ReceiptData {
  const lines = read.lines.filter((line) => line.words.length)
  const all = fold(lines.map(lineText).join('\n'))
  if (!all.trim()) throw new ExtractionError('No se ha leído ningún texto. Prueba con una foto más nítida.')

  const kind: DocumentKind = /\bFACTURA\b/.test(all) && !/\bALBARAN\b/.test(all) ? 'factura' : 'albaran'
  const kindConfidence = /\b(FACTURA|ALBARAN)\b/.test(all) ? 95 : 50

  const number = find(lines, /\b(?:ALBARAN|FACTURA|TICKET|N\.?\s*DOC(?:UMENTO)?)\b\s*(?:N[.ºO°]*\s*)?[:#]?\s*([A-Z0-9][A-Z0-9/-]{2,})/)
  const date = readDate(lines)
  const brand = readBrand(lines)
  const station = readStation(lines)
  const plate = find(lines, /\b(?:MATRICULA|VEHICULO|MAT)\b\.?\s*:?\s*(\d{4}\s?-?\s?[A-Z]{3}|[A-Z]{1,2}\s?-?\s?\d{4}\s?-?\s?[A-Z]{0,2})\b/)

  let productLines = lines.map(readProductLine).filter((line): line is ReceiptLine => line !== null)
  // Si la línea del producto no traía cantidades, se buscan en formato de etiqueta.
  if (!productLines.some((line) => line.litres !== null || line.amount !== null)) {
    const labelled = readLabelledLine(lines)
    if (labelled) productLines = [labelled]
  }

  const base = find(lines, new RegExp(String.raw`\bBASE(?:\s+IMPONIBLE)?\b\s*:?\s*(${NUMBER})\s*(?:EUR|€)?\s*$`))
  const { taxes, confidence: taxConfidence } = readTaxes(lines)
  const total = find(
    lines, new RegExp(String.raw`\bTOTAL\b(?!\s+LITROS)(?:\s+A\s+PAGAR|\s+FACTURA|\s+ALBARAN)?\s*:?\s*(${NUMBER})\s*(?:EUR|€)?\s*$`),
    1, 'last',
  )
  const cents = (found: Found | null) => (found && /[.,]\d{2}$/.test(found.value) ? parseCents(found.value) : null)

  const data: ReceiptData = {
    kind,
    number: number?.value.replace(/\s+/g, '').toUpperCase() ?? '',
    date: date?.iso ?? '',
    brand: brand.brand,
    station: station?.value ?? '',
    plate: plate?.value.replace(/\s+/g, '').toUpperCase() ?? '',
    lines: productLines,
    base: cents(base),
    taxes,
    total: cents(total),
    confidence: {
      kind: kindConfidence,
      number: number?.confidence ?? 0,
      date: date?.confidence ?? 0,
      brand: brand.confidence,
      station: station?.confidence ?? 0,
      // Que no aparezca matrícula no es un error: muchos albaranes no la llevan.
      plate: plate ? plate.confidence : 100,
      base: cents(base) === null ? 0 : base!.confidence,
      taxes: taxConfidence,
      total: cents(total) === null ? 0 : total!.confidence,
    },
  }
  return validated(data)
}

/** Garantiza que la salida cumple el esquema antes de guardarla. */
export function validated(data: unknown): ReceiptData {
  const errors = schemaErrors(data)
  if (errors.length) throw new ExtractionError(`La extracción no cumple el formato esperado: ${errors.slice(0, 3).join('; ')}`)
  return data as ReceiptData
}
