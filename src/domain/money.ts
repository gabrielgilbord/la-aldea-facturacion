import type { Cents } from './types'

const MAX_CENTS = 99_999_999_99

const decimal = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
} as unknown as Intl.NumberFormatOptions)

/** `123456` → `1.234,56` */
export function formatAmount(cents: Cents): string {
  return decimal.format((cents || 0) / 100)
}

/** `123456` → `1.234,56 €`, con espacio irrompible. */
export function formatEuro(cents: Cents): string {
  return `${formatAmount(cents)} €`
}

/**
 * Lee un importe escrito a mano sin pasar por coma flotante.
 * Acepta `152,40`, `152.40`, `1.234,56`, `1234` y `-14`. Un punto seguido de
 * tres cifras es separador de miles, como se escribe en España: `1.234` = 1234 €.
 * Devuelve `null` si está vacío y `NaN` si no es un importe válido.
 */
export function parseAmount(input: string): Cents | null {
  let text = input.replace(/[\s €]/g, '').replace(/^[−–]/, '-')
  if (!text) return null
  const negative = text.startsWith('-')
  if (negative) text = text.slice(1)

  let whole: string
  let fraction = ''
  if (/^\d+(,\d{1,2})?$/.test(text) || /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)) {
    ;[whole = '', fraction = ''] = text.replace(/\./g, '').split(',')
  } else if (/^\d+\.\d{1,2}$/.test(text)) {
    ;[whole = '', fraction = ''] = text.split('.')
  } else {
    return NaN
  }
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (cents > MAX_CENTS) return NaN
  return negative && cents !== 0 ? -cents : cents
}

/** Lee un porcentaje con hasta dos decimales: `7` → 700, `3,5` → 350. */
export function parseRate(input: string): number | null {
  const text = input.replace(/[\s %]/g, '').replace(/^[−–]/, '-').replace('.', ',')
  if (!text) return null
  const match = /^(-?)(\d{1,3})(?:,(\d{1,2}))?$/.exec(text)
  if (!match) return NaN
  const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'))
  if (value > 10_000) return NaN
  return match[1] && value ? -value : value
}

export function formatRate(rate: number): string {
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(rate / 100)
}

/** Aplica un porcentaje redondeando al céntimo, con la mitad alejándose de cero. */
export function applyRate(base: Cents, rate: number): Cents {
  const product = BigInt(base) * BigInt(rate)
  const negative = product < 0n
  const rounded = ((negative ? -product : product) + 5_000n) / 10_000n
  const result = Number(rounded)
  return negative && result ? -result : result
}
