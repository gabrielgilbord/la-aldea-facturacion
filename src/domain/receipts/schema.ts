/**
 * Esquema JSON de lo que devuelve la extracción. Es la única definición: el
 * validador de abajo lo aplica tal cual y un extractor externo (por ejemplo,
 * un modelo de lenguaje) podría recibirlo como formato de salida.
 * Importes en céntimos, litros en milésimas y precios en milésimas de euro:
 * todo enteros.
 */
const confidence = { type: 'integer', minimum: 0, maximum: 100 } as const
const cents = { type: ['integer', 'null'], minimum: -99_999_999_99, maximum: 99_999_999_99 } as const

export const RECEIPT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'number', 'date', 'brand', 'station', 'plate', 'lines', 'base', 'taxes', 'total', 'confidence'],
  properties: {
    kind: { enum: ['albaran', 'factura'] },
    number: { type: 'string', maxLength: 40 },
    date: { type: 'string', pattern: '^(\\d{4}-\\d{2}-\\d{2})?$' },
    brand: { enum: ['DISA', 'SHELL', null] },
    station: { type: 'string', maxLength: 120 },
    plate: { type: 'string', maxLength: 20 },
    lines: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['product', 'litres', 'unitPrice', 'amount', 'confidence'],
        properties: {
          product: { type: 'string', maxLength: 80 },
          litres: { type: ['integer', 'null'], minimum: 0, maximum: 100_000_000 },
          unitPrice: { type: ['integer', 'null'], minimum: 0, maximum: 100_000 },
          amount: cents,
          confidence: {
            type: 'object',
            additionalProperties: false,
            required: ['product', 'litres', 'unitPrice', 'amount'],
            properties: { product: confidence, litres: confidence, unitPrice: confidence, amount: confidence },
          },
        },
      },
    },
    base: cents,
    taxes: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'rate', 'amount'],
        properties: {
          label: { type: 'string', maxLength: 40 },
          rate: { type: ['integer', 'null'], minimum: 0, maximum: 10_000 },
          amount: cents,
        },
      },
    },
    total: cents,
    confidence: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'number', 'date', 'brand', 'station', 'plate', 'base', 'taxes', 'total'],
      properties: {
        kind: confidence, number: confidence, date: confidence, brand: confidence, station: confidence,
        plate: confidence, base: confidence, taxes: confidence, total: confidence,
      },
    },
  },
} as const

/** Subconjunto de JSON Schema que usa el esquema de arriba. */
interface Schema {
  type?: string | readonly string[]
  enum?: readonly unknown[]
  properties?: Readonly<Record<string, Schema>>
  required?: readonly string[]
  additionalProperties?: boolean
  items?: Schema
  minimum?: number
  maximum?: number
  maxLength?: number
  maxItems?: number
  pattern?: string
}

const typeOf = (value: unknown): string => {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number'
  return typeof value
}

/** Devuelve la lista de fallos; vacía si `value` cumple el esquema. */
export function schemaErrors(value: unknown, schema: Schema = RECEIPT_SCHEMA, path = '$'): string[] {
  const errors: string[] = []
  if (schema.enum && !schema.enum.includes(value as never)) {
    return [`${path}: valor no permitido (${JSON.stringify(value)})`]
  }
  if (schema.type) {
    const allowed = typeof schema.type === 'string' ? [schema.type] : schema.type
    const actual = typeOf(value)
    if (!allowed.includes(actual) && !(actual === 'integer' && allowed.includes('number'))) {
      return [`${path}: se esperaba ${allowed.join(' o ')} y es ${actual}`]
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: menor que ${schema.minimum}`)
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: mayor que ${schema.maximum}`)
  }
  if (typeof value === 'string') {
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path}: demasiado largo`)
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: formato no válido`)
  }
  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: demasiados elementos`)
    if (schema.items) value.forEach((item, index) => errors.push(...schemaErrors(item, schema.items, `${path}[${index}]`)))
  }
  if (typeOf(value) === 'object') {
    const record = value as Record<string, unknown>
    for (const key of schema.required ?? []) if (!(key in record)) errors.push(`${path}.${key}: falta`)
    for (const [key, item] of Object.entries(record)) {
      const child = schema.properties?.[key]
      if (child) errors.push(...schemaErrors(item, child, `${path}.${key}`))
      else if (schema.additionalProperties === false) errors.push(`${path}.${key}: campo no previsto`)
    }
  }
  return errors
}
