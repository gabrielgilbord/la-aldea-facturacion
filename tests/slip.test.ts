import { describe, expect, it } from 'vitest'
import { combineReadings, interpretSlip, pickSlip, readSlips, slipCents, SlipError, type Slip } from '@/domain/receipts/slip'
import { parseAccess } from '@/import/ai'
import { sizeForClaude } from '@/import/claude'

// Albaranes inventados.
const line = (quantity: string, price: string, amount: string, concept = 'Queque') => ({ quantity, concept, price, amount })
const slip = (changes: Partial<Slip> = {}): Slip => ({
  number: 'M 000901', store: 'Shell Telde', total: '13,30', unsure: [],
  lines: [line('5', '1,40', '7,00'), line('2', '3,15', '6,30')], box: { x0: 0, y0: 0, x1: 100, y1: 200 }, ...changes,
})

describe('lo que devuelve la IA', () => {
  it('entiende el apóstrofo como coma decimal', () => {
    expect(["7'00", '7’00', '7,00 €', '1.022,40', '', 'ilegible'].map(slipCents)).toEqual([700, 700, 700, 102240, null, null])
  })

  it('da los tres datos y calla si las cuentas salen', () => {
    expect(interpretSlip(slip())).toEqual({
      notes: [],
      reading: { number: 'M 000901', station: 'Shell Telde', total: 1330, confidence: { number: 95, station: 95, total: 95 } },
    })
  })

  it('sin total escrito suma las líneas y lo dice', () => {
    const { reading, notes } = interpretSlip(slip({ total: '' }))
    expect(reading.total).toBe(1330)
    expect(notes).toEqual(['No lleva total escrito: es la suma de sus líneas.'])
    // Si una línea no se lee, no se adivina.
    expect(interpretSlip(slip({ total: '', lines: [line('5', '1,40', '')] })).reading).toMatchObject({ total: null, confidence: { total: 0 } })
    // Un total escrito pero ilegible tampoco se sustituye.
    expect(interpretSlip(slip({ total: '1?,30' })).reading.total).toBeNull()
  })

  it('avisa de una multiplicación mal hecha sin cambiar el precio', () => {
    const { reading, notes } = interpretSlip(slip({ lines: [line('4', '3,15', '14,00', 'Anís'), line('4', '3,15', '14,00', 'Coco'), line('1', '3,15', '3,15')], total: '31,15' }))
    expect(reading).toMatchObject({ total: 3115, confidence: { total: 95 } })
    expect(notes.map((note) => note.replace(/\s/g, ' '))).toEqual([
      'Anís, Coco: 4 × 3,15 € son 12,60 €, y se lee 14,00 €. Compruébalo con la foto.',
    ])
  })

  it('no avisa si lo mal leído es la cantidad o el precio', () => {
    expect(interpretSlip(slip({ lines: [line('5', '3,50', '15,75')], total: '15,75' })).notes).toEqual([])
    expect(interpretSlip(slip({ lines: [line('9', '3,15', '12,60')], total: '12,60' })).notes).toEqual([])
  })

  it('marca en rojo un total que no es la suma, y lo que la IA no ve claro', () => {
    const { reading, notes } = interpretSlip(slip({ total: '18,30', unsure: ['number'] }))
    expect(reading.confidence).toEqual({ number: 60, station: 95, total: 60 })
    expect(notes[0]!.replace(/\s/g, ' ')).toBe('Las líneas suman 13,30 € y el total escrito es 18,30 €.')
  })

  it('usa el nombre de la tienda ya conocida', () => {
    expect(interpretSlip(slip({ store: 'Shell Galdar' }), ['SHELL GÁLDAR']).reading).toMatchObject({ station: 'SHELL GÁLDAR', confidence: { station: 95 } })
    expect(interpretSlip(slip({ store: 'Sebadel' }), ['SEBADAL']).reading).toMatchObject({ station: 'SEBADAL', confidence: { station: 60 } })
  })

  it('rechaza una respuesta con otra forma', () => {
    expect(readSlips(JSON.stringify({ slips: [slip()], cutOff: 1 }))).toEqual({ slips: [slip()], cutOff: 1 })
    for (const bad of ['', '{}', '{"slips":[{}],"cutOff":0}', '{"slips":[],"cutOff":"1"}']) expect(() => readSlips(bad), bad).toThrow(SlipError)
  })

  it('quita la compañía delante de la tienda y los albaranes en blanco', () => {
    const blank = slip({ number: '', store: '', total: '', lines: [] })
    const read = (store: string) => readSlips(JSON.stringify({ slips: [slip({ store }), blank], cutOff: 0 })).slips.map((item) => item.store)
    expect(read('DISA Shell Telde')).toEqual(['Shell Telde'])
    expect(read('E.S. Disa Arucas')).toEqual(['Arucas'])
    expect(read('Disa')).toEqual(['Disa'])
  })
})

describe('las dos lecturas de cada albarán', () => {
  it('elige en el recorte el albarán buscado', () => {
    const other = slip({ number: 'M 000902', box: { x0: 0, y0: 0, x1: 900, y1: 900 } })
    expect(pickSlip([other, slip()], slip())?.number).toBe('M 000901')
    expect(pickSlip([other, slip({ number: 'M 000907' })], slip())?.number).toBe('M 000902')
    expect(pickSlip([], slip())).toBeNull()
  })

  it('acepta el total del recorte si lo confirman sus cuentas, y si no lo marca', () => {
    const [good, bad] = combineReadings([
      { first: slip({ total: '18,30' }), close: slip() },
      { first: slip({ total: '18,30' }), close: slip({ total: '15,30' }) },
    ])
    expect(good).toMatchObject({ total: '13,30', unsure: [] })
    expect(bad!.unsure).toEqual(['total'])
    const [fixed] = combineReadings([{ first: slip(), close: slip({ total: '43,30' }) }])
    expect(fixed).toMatchObject({ total: '13,30', unsure: ['total'] })
  })

  it('marca el número y la tienda si no coinciden, y todo si falta el recorte', () => {
    const [changed, missing] = combineReadings([
      { first: slip({ number: 'M 000907', store: 'Arucas' }), close: slip({ store: 'Aruras' }) },
      { first: slip(), close: null },
    ])
    expect(changed!.unsure).toEqual(['number', 'station'])
    expect(missing!.unsure).toEqual(['number', 'station', 'total'])
  })

  it('una letra suelta no crea otra tienda si la foto confirma el nombre', () => {
    const [, second] = combineReadings([{ first: slip(), close: slip() }, { first: slip(), close: slip({ store: 'Shell Telda' }) }])
    expect(second).toMatchObject({ store: 'Shell Telde', unsure: [] })
  })
})

describe('acceso a la IA', () => {
  it('admite una clave de Claude', () => {
    const key = `sk-ant-${'prueba'.repeat(5)}`
    expect(parseAccess(` ${key}\n`)).toEqual({ key })
    expect(parseAccess('sk-ant-corta')).toBeNull()
  })

  it('envía la foto al tamaño que ve Claude', () => {
    expect(sizeForClaude(1200, 1600)).toEqual([1200, 1600])
    const [width, height] = sizeForClaude(3000, 4000)
    expect(Math.ceil(width / 28) * Math.ceil(height / 28)).toBeLessThanOrEqual(4784)
    expect(width / height).toBeCloseTo(0.75, 2)
    expect(width).toBeGreaterThan(1600)
  })

  it('solo admite el servicio propio con su contraseña', () => {
    const key = 'abcdefghij0123456789'
    expect(parseAccess(` https://lector.prueba.workers.dev/#${key} `)).toEqual({ url: 'https://lector.prueba.workers.dev', key })
    for (const bad of ['', 'hola', `http://lector.prueba.workers.dev/#${key}`, 'https://lector.prueba.workers.dev/#corta', `https://ejemplo.com/#${key}`, `https://workers.dev.ejemplo.com/#${key}`]) {
      expect(parseAccess(bad), bad).toBeNull()
    }
  })
})
