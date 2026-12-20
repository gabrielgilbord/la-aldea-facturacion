import type { Series } from './types'

export function formatNumber(series: Series, value: number): string {
  return series.prefix + String(value).padStart(series.padding, '0')
}

/**
 * Clave de unicidad. `520`, `0520` y ` 0520 ` son la misma factura dentro de una
 * serie, así que se ignoran espacios, mayúsculas y ceros a la izquierda.
 */
export function numberKey(seriesId: string, number: string): string {
  const normalized = number
    .replace(/\s+/g, '')
    .toLocaleUpperCase('es')
    .replace(/\d+/g, (digits) => digits.replace(/^0+(?=\d)/, ''))
  return `${seriesId}::${normalized}`
}

/**
 * Primer número libre desde el inicial de la serie. Se deduce de las facturas que
 * existen, borradores incluidos, en lugar de mantener un contador aparte: así no
 * puede desincronizarse y el número de un borrador eliminado se vuelve a usar.
 */
export function nextNumber(series: Series, usedKeys: ReadonlySet<string>): string {
  let value = series.start
  while (usedKeys.has(numberKey(series.id, formatNumber(series, value)))) value += 1
  return formatNumber(series, value)
}
