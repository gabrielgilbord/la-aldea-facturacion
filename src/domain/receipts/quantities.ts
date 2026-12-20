import type { Cents } from '../types'
import type { MilliEuros, Millilitres } from './types'

/**
 * Lee un número con decimales sin pasar por coma flotante y lo devuelve como
 * entero escalado: `parseScaled('45,2', 3)` = 45200. Acepta coma o punto
 * decimal y punto de miles (`1.234,56`). Devuelve `null` si no es un número.
 * Si trae más decimales de los pedidos, se redondea la mitad hacia arriba.
 */
export function parseScaled(input: string, decimals: number): number | null {
  let text = input.replace(/[\s€]/g, '').replace(/^[−–]/, '-')
  if (!text) return null
  const negative = text.startsWith('-')
  if (negative) text = text.slice(1)
  let whole: string
  let fraction: string
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) {
    ;[whole = '', fraction = ''] = text.replace(/\./g, '').split(',')
  } else if (/^\d+([.,]\d+)?$/.test(text)) {
    ;[whole = '', fraction = ''] = text.split(/[.,]/)
  } else {
    return null
  }
  const kept = fraction.slice(0, decimals).padEnd(decimals, '0')
  let value = BigInt(whole + kept)
  if (fraction.length > decimals && Number(fraction[decimals]) >= 5) value += 1n
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null
  const result = Number(value)
  return negative && result ? -result : result
}

export const parseLitres = (input: string): Millilitres | null => parseScaled(input, 3)
export const parseUnitPrice = (input: string): MilliEuros | null => parseScaled(input, 3)
export const parseCents = (input: string): Cents | null => parseScaled(input, 2)
/** Porcentaje en centésimas: `7` = 700, `6,5` = 650. */
export const parsePercent = (input: string): number | null => parseScaled(input.replace('%', ''), 2)

/** Litros × precio por litro, redondeado al céntimo (la mitad se aleja de cero). */
export function lineAmount(litres: Millilitres, unitPrice: MilliEuros): Cents {
  // ml × milésimas de euro = millonésimas de euro; un céntimo son 10 000.
  const product = BigInt(litres) * BigInt(unitPrice)
  const negative = product < 0n
  const rounded = ((negative ? -product : product) + 5_000n) / 10_000n
  const result = Number(rounded)
  return negative && result ? -result : result
}

const format = (value: number, decimals: number, min = decimals) =>
  new Intl.NumberFormat('es-ES', { minimumFractionDigits: min, maximumFractionDigits: decimals })
    .format(value / 10 ** decimals)

export const formatLitres = (value: Millilitres) => format(value, 3, 2)
export const formatUnitPrice = (value: MilliEuros) => format(value, 3)
