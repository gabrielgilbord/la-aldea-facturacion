import { describe, expect, it } from 'vitest'
import { defaultSettings, newInvoice, newRectification } from '@/domain/factories'
import { cleanRef, findRepeatedRefs, lineLabel, parsePastedLines } from '@/domain/lines'
import { nextNumber, numberKey } from '@/domain/numbering'
import { formatDate, groupByPeriod, isValidDate, monthName, today } from '@/domain/periods'
import { computeTotals } from '@/domain/totals'
import { validateIssue } from '@/domain/validation'
import { testClient, testInvoice, testIssuer } from './helpers'

const series = { id: 's', name: 'S', prefix: '', padding: 4, start: 520 }

describe('numeración', () => {
  it('propone el siguiente libre y reutiliza huecos', () => {
    const keys = (...numbers: string[]) => new Set(numbers.map((number) => numberKey('s', number)))
    expect(nextNumber(series, keys())).toBe('0520')
    expect(nextNumber(series, keys('0520', '0521'))).toBe('0522')
    expect(nextNumber(series, keys('0520', '0522'))).toBe('0521')
    expect(nextNumber({ ...series, prefix: 'A-', padding: 3 }, keys('A-520'))).toBe('A-521')
  })
  it('reconoce el mismo número escrito de otra forma', () => {
    expect(numberKey('s', ' 520')).toBe(numberKey('s', '0520'))
    expect(numberKey('s', 'r-01')).toBe(numberKey('s', 'R-1'))
    expect(numberKey('s', '0520')).not.toBe(numberKey('s', '05520'))
    expect(numberKey('s', '0520')).not.toBe(numberKey('t', '0520'))
  })
})

describe('albaranes', () => {
  it('añade la palabra ALBARÁN una sola vez', () => {
    expect(lineLabel('761/762')).toBe('ALBARÁN 761/762')
    expect(lineLabel('Albarán 0801')).toBe('ALBARÁN 0801')
    expect(lineLabel('albaran nº 12')).toBe('ALBARÁN 12')
    expect(lineLabel('  ')).toBe('')
    expect(cleanRef('Albaricoques 3')).toBe('Albaricoques 3')
  })
  it('interpreta filas pegadas', () => {
    const rows = parsePastedLines('ALBARÁN 761/762\t152,40 €\n0801\t18.50\n0827 31,65\n')
    expect(rows?.map(({ ref, amount }) => [ref, amount])).toEqual([['761/762', 15240], ['0801', 1850], ['0827', 3165]])
    expect(parsePastedLines('761/762')).toBeNull()
  })
  it('avisa de albaranes ya facturados al mismo cliente', () => {
    const previous = testInvoice([['0801', 100]], { number: '0520', clientId: 'c' })
    const current = testInvoice([['801', 1], ['0801', 100], ['0801', 2]], { clientId: 'c' })
    const repeated = [...findRepeatedRefs(current, [previous, current]).values()]
    expect(repeated).toEqual(['Ya está en la factura 0520', 'Repetido en esta factura'])
    expect(findRepeatedRefs({ ...current, clientId: 'otro' }, [previous]).size).toBe(1)
  })
})

describe('períodos', () => {
  it('agrupa por fecha de emisión, años recientes primero', () => {
    expect(groupByPeriod(['2025-08-31', '2026-01-02', '2025-08-01', '2025-01-15'])).toEqual([
      { year: 2026, count: 1, months: [{ month: 1, count: 1 }] },
      { year: 2025, count: 3, months: [{ month: 1, count: 1 }, { month: 8, count: 2 }] },
    ])
  })
  it('trata las fechas sin zonas horarias', () => {
    expect(today(new Date(2025, 0, 1, 0, 5))).toBe('2025-01-01')
    expect(formatDate('2025-08-31')).toBe('31/08/2025')
    expect(isValidDate('2025-02-30')).toBe(false)
    expect(monthName(8)).toBe('Agosto')
  })
})

describe('finalizar y rectificar', () => {
  it('exige decidir el impuesto y completar las líneas', () => {
    const invoice = newInvoice(defaultSettings(), testClient())
    invoice.sections[0]!.lines[0]!.ref = '1'
    const fields = validateIssue(invoice, testIssuer()).map((error) => error.field)
    expect(fields).toContain('numero')
    expect(fields).toContain('impuesto-modo')
    expect(fields).toContain(`importe-${invoice.sections[0]!.lines[0]!.id}`)
  })
  it('acepta una factura completa', () => {
    expect(validateIssue(testInvoice([['1', 100]], { number: '1' }), testIssuer())).toEqual([])
  })
  it('anular invierte exactamente el total sin tocar la original', () => {
    const original = testInvoice([['1', 10050], ['2', 333]], { number: '0520', handling: 100, status: 'issued' })
    original.tax = { ...original.tax, mode: 'percent', rate: 700, amount: null }
    const copy = structuredClone(original)
    const cancel = newRectification(original, 'cancel', 'Error')
    expect(computeTotals(cancel).total).toBe(-computeTotals(original).total)
    expect(cancel).toMatchObject({ status: 'draft', number: '', rectifies: { number: '0520' } })
    expect(original).toEqual(copy)
  })
})
