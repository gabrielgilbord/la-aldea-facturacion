import { BRAND_NAMES, type Brand } from './types'

/** Quita tildes y diéresis para comparar, conservando la ñ. */
function fold(text: string): string {
  return text
    .replace(/ñ/g, '\u0000').replace(/Ñ/g, '\u0001')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/\u0000/g, 'ñ').replace(/\u0001/g, 'Ñ')
}

/**
 * Palabras que acompañan al nombre de la estación pero no lo son: la marca,
 * «estación de servicio», «E.S.», «gasolinera», «área de servicio».
 * Se aplican sobre texto ya sin tildes y en mayúsculas.
 */
const NOISE = [
  /\bDISA\b/g,
  /\bSHELL\b/g,
  /\bESTACION(?:ES)?\s+DE\s+SERVICIOS?\b/g,
  /\bAREA\s+DE\s+SERVICIO\b/g,
  /\bGASOLINERA\b/g,
  /(?:^|\s)E\s*\.?\s*S\s*\.?(?=\s|$)/g,
  /\bEE\s*\.?\s*SS\s*\.?(?=\s|$)/g,
]

/** Nombre de la estación sin marca ni rótulos, sin tildes y en mayúsculas: sirve de clave. */
export function stationKey(name: string): string {
  let text = fold(name).toLocaleUpperCase('es').replace(/[“”"«».,;:()\-–—_/\\]+/g, ' ')
  for (const pattern of NOISE) text = text.replace(pattern, ' ')
  return text.replace(/\s+/g, ' ').trim()
}

const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'a'])

/** `LA ALDEA` → `La Aldea`; `SAN NICOLAS DE TOLENTINO` → `San Nicolas de Tolentino`. */
function titleCase(text: string): string {
  return text
    .toLocaleLowerCase('es')
    .split(' ')
    .map((word, index) => {
      if (index > 0 && SMALL.has(word)) return word
      return word.charAt(0).toLocaleUpperCase('es') + word.slice(1)
    })
    .join(' ')
}

/** Nombre limpio conservando tildes: quita marca y rótulos del texto leído. */
export function cleanStationName(name: string): string {
  // La clave dice qué palabras quedan; se recorren las originales para conservar sus tildes.
  const words = name.replace(/[“”"«».,;:()\-–—_/\\]+/g, ' ').split(/\s+/).filter(Boolean)
  const keyWords = stationKey(name).split(' ').filter(Boolean)
  const result: string[] = []
  let index = 0
  for (const word of words) {
    if (index < keyWords.length && fold(word).toLocaleUpperCase('es') === keyWords[index]) {
      result.push(word)
      index += 1
    }
  }
  return titleCase(result.join(' '))
}

/**
 * Nombre de la estación tal como va en la factura.
 * DISA: solo el nombre («TAMARACEITE»). Shell: «SHELL» y el nombre («SHELL GÁLDAR»).
 * En mayúsculas y con tildes, como en las facturas de M La Aldea.
 */
export function stationDisplayName(brand: Brand, name: string): string {
  const clean = cleanStationName(name)
  const shown = brand === 'SHELL' ? (clean ? `${BRAND_NAMES.SHELL} ${clean}` : BRAND_NAMES.SHELL) : clean
  return shown.toLocaleUpperCase('es-ES')
}

/** La marca sale del propio nombre: solo las de Shell la llevan escrita. */
export const brandOf = (name: string): Brand => (/\bshell\b/i.test(name) ? 'SHELL' : 'DISA')

/** Nombre de la tienda en la factura, con la marca deducida. */
export const storeName = (name: string) => stationDisplayName(brandOf(name), name)

/** Identifica la estación: la misma con otra grafía da la misma clave; otra marca, otra estación. */
export const stationId = (brand: Brand, name: string) => `${brand}::${stationKey(name)}`

/**
 * Entre varias grafías de la misma estación elige la que se imprime: la más
 * repetida y, a igualdad, la que lleva tildes (el OCR suele perderlas).
 */
export function preferredStationName(brand: Brand, names: string[]): string {
  const counts = new Map<string, number>()
  for (const name of names) {
    const display = stationDisplayName(brand, name)
    if (display) counts.set(display, (counts.get(display) ?? 0) + 1)
  }
  const accents = (text: string) => (text === fold(text) ? 0 : 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || accents(b[0]) - accents(a[0]) || a[0].localeCompare(b[0], 'es'))[0]?.[0] ?? ''
}

/** Letras de diferencia entre dos textos, sin seguir contando si pasan de `limit`. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]!
}

/**
 * Busca `text` entre las tiendas ya usadas. Admite una letra mal leída por cada
 * seis. Con `inside`, la tienda puede ser solo una parte del texto.
 */
export function matchKnownStation(
  text: string, known: readonly string[], inside = false,
): { name: string; exact: boolean } | null {
  const brand = brandOf(text)
  const words = stationKey(text).split(' ').filter(Boolean)
  let best: { name: string; errors: number; length: number } | null = null
  for (const name of known) {
    const key = stationKey(name)
    if (key.length < 4 || brandOf(name) !== brand) continue
    const size = key.split(' ').length
    const limit = Math.floor(key.length / 6)
    const windows = inside
      ? words.map((_, index) => words.slice(index, index + size)).filter((part) => part.length === size)
      : [words]
    for (const part of windows) {
      const errors = distance(part.join(' '), key, limit)
      if (errors > limit) continue
      if (!best || errors < best.errors || (errors === best.errors && key.length > best.length)) {
        best = { name, errors, length: key.length }
      }
    }
  }
  return best && { name: best.name, exact: best.errors === 0 }
}
