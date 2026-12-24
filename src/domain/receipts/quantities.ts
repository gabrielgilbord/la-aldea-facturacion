import type { Cents } from '../types'

/**
 * Lee un número con decimales sin pasar por coma flotante y lo devuelve como
 * entero escalado: `parseScaled('45,2', 2)` = 4520. Acepta coma o punto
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

export const parseCents = (input: string): Cents | null => parseScaled(input, 2)
