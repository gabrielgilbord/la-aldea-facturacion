import { describe, expect, it } from 'vitest'
import { applyRate, formatAmount, formatEuro, parseAmount, parseRate } from '@/domain/money'
import { computeTotals } from '@/domain/totals'
import { testInvoice } from './helpers'

describe('importes', () => {
  it.each([
    ['152,40', 15240], ['152.40', 15240], ['14', 1400], ['14,5', 1450], ['1.234,56', 123456],
    ['1.234', 123400], ['1234,5', 123450], [' 31,65 € ', 3165], ['-14,00', -1400], ['0', 0],
    ['-0', 0], ['1.234.567,89', 123456789],
  ])('lee «%s»', (input, cents) => expect(parseAmount(input)).toBe(cents))

  it.each(['abc', '12,345', '1,2,3', '1.23.4', '12.3456', ',', '1,234.56', '99999999999'])(
    'rechaza «%s»', (input) => expect(parseAmount(input)).toBeNaN())

  it('distingue vacío de cero', () => expect(parseAmount('  ')).toBeNull())

  it('formatea en español, también los millares de cuatro cifras', () => {
    expect(formatAmount(123456)).toBe('1.234,56')
    expect(formatEuro(22105)).toBe('221,05 €')
    expect(formatAmount(-1400)).toBe('-14,00')
  })

  it('lee porcentajes', () => {
    expect(parseRate('3,5')).toBe(350)
    expect(parseRate('7 %')).toBe(700)
    expect(parseRate('-15')).toBe(-1500)
    expect(parseRate('101')).toBeNaN()
    expect(parseRate('x')).toBeNaN()
  })

  it('redondea la mitad alejándose de cero', () => {
    expect(applyRate(50, 100)).toBe(1) // 0,5 céntimos
    expect(applyRate(-50, 100)).toBe(-1)
    expect(applyRate(49, 100)).toBe(0)
    expect(applyRate(10050, 350)).toBe(352) // 351,75
  })
})

describe('totales', () => {
  it('reproduce la factura de referencia', () => {
    const totals = computeTotals(testInvoice([['761/762', 15240], ['0801', 1850], ['0827', 3165], ['0833', 1850]]))
    expect(totals).toMatchObject({ subtotal: 22105, tax: 0, charges: 0, total: 22105, lineCount: 4 })
  })

  it('no arrastra errores de coma flotante', () => {
    const lines = Array.from({ length: 1000 }, (_, i): [string, number] => [String(i), 10])
    expect(computeTotals(testInvoice(lines)).subtotal).toBe(10000)
    expect(computeTotals(testInvoice([['a', parseAmount('0,1')], ['b', parseAmount('0,2')]])).subtotal).toBe(30)
  })

  it('ignora líneas vacías e importes no válidos', () => {
    const totals = computeTotals(testInvoice([['1', 100], ['', null], ['2', NaN]]))
    expect(totals.subtotal).toBe(100)
    expect(totals.lineCount).toBe(2)
  })

  it('aplica impuesto, gastos y ajustes', () => {
    const invoice = testInvoice([['1', 10050]], {
      handling: 500, shipping: 250,
      adjustments: [
        { id: 'a', label: 'RETENCIÓN', mode: 'percent', rate: -1000, amount: null },
        { id: 'b', label: 'DESCUENTO', mode: 'amount', rate: null, amount: -100 },
      ],
    })
    invoice.tax = { mode: 'percent', label: 'IMPUESTO X', rate: 350, amount: null, includeCharges: false }
    expect(computeTotals(invoice)).toMatchObject({ subtotal: 10050, tax: 352, charges: 750 })
    expect(computeTotals(invoice).total).toBe(10050 + 352 + 750 - 1005 - 100)
    invoice.tax.includeCharges = true
    expect(computeTotals(invoice).tax).toBe(378)
  })
})
