import type { Cents } from '../types'
import { parseCents } from './quantities'
import { rowsOf, splitByAnchors, unionBox, type Anchor, type Box, type ReadLine, type ReadWord } from './split'
import { matchKnownStation, stationKey } from './stations'
import { emptyReading, RECEIPT_FIELDS, type Confidence, type ReceiptReading } from './types'

/** Texto de una foto o página, venga del OCR o de la capa de texto de un PDF. */
export interface ReadText { lines: ReadLine[] }

export class ExtractionError extends Error {}

/** Un albarán encontrado en la foto y el trozo que ocupa. */
export interface FoundReceipt { reading: ReceiptReading; lines: ReadLine[]; box: Box }

const lineText = (line: ReadLine) => line.words.map((word) => word.text).join(' ')
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase()

/** Palabras que ocupan las posiciones `from`-`to` del texto de la línea. */
function wordsBetween(line: ReadLine, from: number, to: number): ReadWord[] {
  let position = 0
  return line.words.filter((word) => {
    const start = position
    position += word.text.length + 1
    return start < to && start + word.text.length > from
  })
}
const lowest = (words: ReadWord[]): Confidence =>
  words.length ? Math.round(Math.min(...words.map((word) => word.confidence))) : 0

// ---------- Número ----------

const REF = String.raw`((?:[A-Z]{1,3}\s?-\s?|[A-Z])?\d[\dA-Z]*(?:\s?[/-]\s?\d+)*)`
/** Lo que hay entre la palabra y el número: «Nº», «N.:», «NUM.», y cómo lo lee a veces el OCR («N2», «N*»). */
const NUMBER_SIGN = String.raw`(?:\s*(?:DE\s+(?:ENTREGA|VENTA)|N[2%?*]\s|NUM(?:ERO)?\b|N?[ºO°]?(?=[\s.:*#"'º°-]|\d)))?[\s.:*#"'º°=_-]*`
const ALBARAN = String.raw`\b[A4][L1I]BAR[A4][NM](?:ES)?\b`
const LABELS = [
  ALBARAN,
  // Solo si en la foto no pone «albarán» en ningún sitio.
  String.raw`\b(?:TICKET|FACTURA|N\.?\s*DOC(?:UMENTO)?|DOCUMENTO)\b`,
  String.raw`\bN(?:[º°]|UM(?:ERO)?\b)`,
]
const isDate = (value: string) => /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(value)

interface NumberFound extends Anchor { confidence: Confidence }

function numberAt(line: ReadLine, match: RegExpExecArray | RegExpMatchArray): NumberFound | null {
  const raw = match[1]!
  const start = match.index! + match[0].lastIndexOf(raw)
  const value = raw.replace(/\s/g, '')
  const rest = fold(lineText(line)).slice(start + raw.length)
  if (isDate(value) || value.replace(/\D/g, '').length < 2 || /^[.,]\d/.test(rest)) return null
  const words = wordsBetween(line, match.index!, start + raw.length)
  return {
    number: value, box: unionBox(words.map((word) => word.box)),
    confidence: lowest(wordsBetween(line, start, start + raw.length)),
  }
}

/** Todos los números de albarán de la foto, sin repetir el que salga dos veces. */
function findNumbers(lines: ReadLine[]): NumberFound[] {
  for (const label of LABELS) {
    const found: NumberFound[] = []
    lines.forEach((line, index) => {
      const text = fold(lineText(line))
      const before = found.length
      for (const match of text.matchAll(new RegExp(label + NUMBER_SIGN + REF, 'g'))) {
        const number = numberAt(line, match)
        if (number) found.push(number)
      }
      // «ALBARÁN» de título y el número justo debajo.
      const title = new RegExp(label).exec(text)
      const next = lines[index + 1]
      if (found.length > before || !title || !next) return
      const below = new RegExp(`^${NUMBER_SIGN}${REF}(?=\\s|$)`).exec(fold(lineText(next)))
      const number = below && numberAt(next, below)
      if (number) {
        const titleBox = unionBox(wordsBetween(line, title.index, title.index + title[0].length).map((word) => word.box))
        found.push({ ...number, box: unionBox([titleBox, number.box]) })
      }
    })
    const unique = new Map<string, NumberFound>()
    for (const item of found) {
      const previous = unique.get(item.number)
      if (!previous) unique.set(item.number, item)
      else previous.confidence = Math.max(previous.confidence, item.confidence)
    }
    if (unique.size) return [...unique.values()]
  }
  return []
}

// ---------- Precio ----------

const AMOUNT = /(?<![\d.,/-])(\d{1,3}(?:\.\d{3})+|\d+)\s?[.,]\s?(\d{2})(?![.,/-]?\d)(?!\s*%)/g

interface AmountFound { value: Cents; confidence: Confidence }

function amountsIn(line: ReadLine): AmountFound[] {
  const text = lineText(line)
  return [...text.matchAll(AMOUNT)].flatMap((match) => {
    const value = parseCents(`${match[1]!.replace(/\./g, '')},${match[2]}`)
    return value === null ? [] : [{ value, confidence: lowest(wordsBetween(line, match.index, match.index + match[0].length)) }]
  })
}

function findTotal(lines: ReadLine[], words: ReadWord[]): AmountFound | null {
  // Primero las líneas del OCR; si «TOTAL» quedó separado de su importe, las filas rehechas por altura.
  const groups = [lines, rowsOf(words)]
  const labels = [
    /\bTOTAL\s+(?:A\s+PAGAR|ALBARAN|FACTURA|EUR|€)/,
    /(?<!\bSUB[\s-]?)\bT[O0]TAL\b(?!\s+(?:LITROS|UNID|BULTOS|PIEZAS|BASE|IGIC|IVA))/,
    /\b(?:IMPORTE|PRECIO)\b/,
  ]
  for (const label of labels) {
    for (const group of groups) {
      for (const line of [...group].reverse()) {
        if (!label.test(fold(lineText(line)))) continue
        const amount = amountsIn(line).at(-1)
        if (amount) return amount
      }
    }
  }
  // Sin rótulo solo vale si no hay duda de cuál es: con varios importes se deja vacío.
  // Y si hay un «TOTAL» que no se ha podido leer, ningún otro importe lo sustituye.
  if (lines.some((line) => labels[1]!.test(fold(lineText(line))))) return null
  const amounts = lines.flatMap(amountsIn)
  const single = new Set(amounts.map((item) => item.value)).size === 1 ? amounts[0]! : null
  return single && { ...single, confidence: Math.min(single.confidence, 60) }
}

// ---------- Tienda ----------

const STATION_LABELS = [
  /\b(?:ESTACION(?:ES)?\s+DE\s+SERVICIOS?|AREA\s+DE\s+SERVICIO|GASOLINERA)\b[\s:.-]*(.*)$/,
  /(?:^|[\s:])E\s?\.\s?S\s?\.?(?=[\s:])[\s:.-]*(.*)$/,
  /\b(?:TIENDA|CENTRO(?:\s+DE\s+TRABAJO)?|DESTINO|ESTACION|ENTREGAR?\s+EN|LUGAR\s+DE\s+ENTREGA|ESTABLECIMIENTO)\b\s*[:.-]*\s*(.*)$/,
]
const CLIENT_LABEL = /\b(?:CLIENTE|SR(?:ES)?\.|NOMBRE)\s*[:.-]*\s*(.*)$/
/** Lo que ya no es nombre de tienda aunque vaya en la misma línea. */
const STOP = /\s*(?:[|]|\b(?:FECHA|ALBARAN|TEL(?:EFONO|F)?|TFNO|C\.?I\.?F|N\.?I\.?F|HORA|TOTAL)\b|N[º°]).*$/
/** Razones sociales y rótulos que llevan la marca pero no dicen la tienda. */
const COMPANY = /\b(?:RED|GRUPO|PETROL\w*|ESPANA|S\s?\.?\s?[AL]\s?\.?(?:\s?U\s?\.?)?|PRODALCA|REPOSTERIA)(?=\W|$)/

interface StationFound { name: string; confidence: Confidence }

function cleanLabel(line: ReadLine, start: number): StationFound | null {
  const original = lineText(line)
  const cut = STOP.exec(fold(original).slice(start))
  let end = cut ? start + cut.index : original.length
  // Manchas del borde del papel leídas como una o dos letras sueltas.
  for (const word of wordsBetween(line, start, end).reverse()) {
    if (word.confidence >= 50 || word.text.length > 2) break
    end = original.lastIndexOf(word.text, end - 1)
  }
  const name = original.slice(start, end).replace(/^[^\p{L}]+|[^\p{L}\d)]+$/gu, '')
    // «gú» ante e o i no existe en español: es una «gü» mal leída (Agüimes, Güímar).
    .replace(/(g)ú(?=[eiéí])/gi, (match, g: string) => g + (match.endsWith('Ú') ? 'Ü' : 'ü'))
  if (!/\p{L}{2}/u.test(name)) return null
  return { name, confidence: lowest(wordsBetween(line, start, end).filter((word) => /[\p{L}\d]/u.test(word.text))) }
}

function findStation(lines: ReadLine[], known: readonly string[]): StationFound | null {
  const all = fold(lines.map(lineText).join('\n'))
  const isShell = /\bSHELL\b/.test(all) && !/\bDISA\b/.test(all)
  const finish = (found: StationFound): StationFound | null => {
    if (!stationKey(found.name)) return null
    const name = isShell && !/shell/i.test(found.name) ? `SHELL ${found.name}` : found.name
    // Si ya se ha facturado a esa tienda, se usa su nombre, con sus tildes.
    const match = matchKnownStation(name, known)
    if (!match) return { name, confidence: found.confidence }
    return { name: match.name, confidence: match.exact ? Math.max(found.confidence, 90) : Math.min(found.confidence, 80) }
  }
  const labelled = (pattern: RegExp): StationFound | null => {
    for (const [index, line] of lines.entries()) {
      const text = fold(lineText(line))
      const match = pattern.exec(text)
      if (!match) continue
      const here = cleanLabel(line, text.length - match[1]!.length)
      const next = lines[index + 1]
      const found = here ?? (next ? cleanLabel(next, 0) : null)
      if (!found || COMPANY.test(fold(found.name))) continue
      const result = finish(found)
      if (result) return result
    }
    return null
  }

  for (const pattern of STATION_LABELS) {
    const found = labelled(pattern)
    if (found) return found
  }
  // Una tienda conocida escrita en cualquier parte. «M La Aldea» es quien emite, no la tienda.
  const candidates = lines.filter((line) => !/REPOSTERIA|\bM\W{0,3}LA\s+ALDEA\b/.test(fold(lineText(line))))
  for (const line of candidates) {
    const match = matchKnownStation(isShell ? `SHELL ${lineText(line)}` : lineText(line), known, true)
    if (match) return { name: match.name, confidence: match.exact ? Math.max(86, lowest(line.words)) : 75 }
  }
  // «DISA Tamaraceite», «Shell Gáldar».
  for (const line of candidates) {
    const text = fold(lineText(line))
    if (!/\b(?:DISA|SHELL)\b/.test(text) || COMPANY.test(text)) continue
    const found = cleanLabel(line, 0)
    const result = found && finish(found)
    if (result) return { ...result, confidence: Math.min(result.confidence, 90) }
  }
  return labelled(CLIENT_LABEL)
}

// ---------- Conjunto ----------

/** Por debajo de esto lo leído no es fiable ni como propuesta: se deja vacío. */
const UNREADABLE: Confidence = 30

/**
 * Busca los albaranes de una foto y saca de cada uno el número, la tienda y el
 * precio. No inventa nada: lo que no se encuentra queda vacío y con confianza 0.
 */
export function parseReceipts(read: ReadText, known: readonly string[] = []): FoundReceipt[] {
  const lines = read.lines.filter((line) => line.words.length)
  if (!lines.length) throw new ExtractionError('No se ha leído ningún texto. Prueba con una foto más nítida.')
  return splitByAnchors(lines, findNumbers(lines)).map((group) => {
    const words = group.flatMap((line) => line.words)
    const clear = <T extends { confidence: Confidence }>(found: T | null | undefined) =>
      (found && found.confidence >= UNREADABLE ? found : null)
    const number = clear(findNumbers(group)[0])
    const station = clear(findStation(group, known))
    const total = clear(findTotal(group, words))
    return {
      lines: group,
      box: unionBox(words.map((word) => word.box)),
      reading: {
        number: number?.number ?? '', station: station?.name.replace(/\s+/g, ' ').trim() ?? '', total: total?.value ?? null,
        confidence: {
          number: number?.confidence ?? 0, station: station?.confidence ?? 0, total: total?.confidence ?? 0,
        },
      },
    }
  })
}

/** Junta varias lecturas del mismo albarán: de cada dato, la más segura. */
export function mergeReadings(readings: readonly ReceiptReading[]): ReceiptReading {
  const best = emptyReading()
  for (const reading of readings) {
    for (const field of RECEIPT_FIELDS) {
      if (reading.confidence[field] <= best.confidence[field]) continue
      Object.assign(best, { [field]: reading[field] })
      best.confidence[field] = reading.confidence[field]
    }
  }
  return best
}
