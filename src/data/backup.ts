import { completeSettings, defaultSettings, emptyClient, emptyIssuer, pendingTax } from '@/domain/factories'
import { numberKey } from '@/domain/numbering'
import { isValidDate } from '@/domain/periods'
import type {
  Adjustment, Client, ClientSnapshot, Invoice, InvoiceSection, Issuer, Logo, Series, Settings, TaxConfig,
} from '@/domain/types'
import type { Snapshot } from './repository'

const APP = 'gestor-facturacion'
const VERSION = 1

export interface Backup {
  exportedAt: string
  snapshot: Snapshot
}

export function serializeBackup(snapshot: Snapshot, exportedAt: string): string {
  return JSON.stringify({ app: APP, version: VERSION, exportedAt, ...snapshot }, null, 2)
}

/** El archivo viene de fuera: se lee campo a campo en lugar de confiar en su forma. */
type Raw = Record<string, unknown>

export class BackupError extends Error {}

const damaged = (detail: string) => new BackupError(`La copia está dañada: ${detail}. No se ha cambiado nada.`)

const object = (value: unknown, what: string): Raw => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw damaged(`${what} no es válido`)
  return value as Raw
}
const list = (value: unknown, what: string): unknown[] => {
  if (!Array.isArray(value)) throw damaged(`falta la lista de ${what}`)
  return value
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const required = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || !value) throw damaged(`falta ${what}`)
  return value
}
const integerOrNull = (value: unknown, what: string): number | null => {
  if (value === null || value === undefined) return null
  if (!Number.isSafeInteger(value)) throw damaged(`${what} no es un importe válido`)
  return value as number
}

/** Conserva los campos de texto conocidos de la plantilla e ignora lo demás. */
function texts<T extends object>(template: T, raw: Raw): T {
  const result = { ...template } as Raw
  for (const [key, value] of Object.entries(template)) {
    if (typeof value === 'string' && typeof raw[key] === 'string') result[key] = raw[key]
  }
  return result as T
}

const readIssuer = (value: unknown): Issuer => {
  const raw = object(value, 'el emisor')
  return { ...texts(emptyIssuer(), raw), logoId: textOrNull(raw.logoId) }
}

const readClient = (value: unknown): Client => {
  const raw = object(value, 'un cliente')
  return {
    ...texts(emptyClient(), raw),
    id: required(raw.id, 'el identificador de un cliente'),
    name: required(raw.name, 'el nombre de un cliente'),
    favorite: raw.favorite === true,
  }
}

const readSnapshotClient = (value: unknown): ClientSnapshot | null =>
  value === null || value === undefined
    ? null
    : texts<ClientSnapshot>(
        { name: '', taxId: '', address: '', postalCode: '', city: '', province: '', country: '' },
        object(value, 'el cliente de una factura'),
      )

const readTax = (value: unknown): TaxConfig => {
  const raw = object(value, 'el impuesto')
  const mode = (['pending', 'none', 'percent', 'amount'] as const).find((item) => item === raw.mode)
  if (!mode) throw damaged('el tipo de impuesto no es válido')
  return {
    ...pendingTax(), mode, label: text(raw.label),
    rate: integerOrNull(raw.rate, 'el impuesto'), amount: integerOrNull(raw.amount, 'el impuesto'),
    includeCharges: raw.includeCharges === true,
  }
}

const readAdjustment = (value: unknown): Adjustment => {
  const raw = object(value, 'un ajuste')
  return {
    id: required(raw.id, 'el identificador de un ajuste'), label: text(raw.label),
    mode: raw.mode === 'percent' ? 'percent' : 'amount',
    rate: integerOrNull(raw.rate, 'un ajuste'), amount: integerOrNull(raw.amount, 'un ajuste'),
  }
}

const readSection = (value: unknown): InvoiceSection => {
  const raw = object(value, 'un centro')
  return {
    id: required(raw.id, 'el identificador de un centro'), center: text(raw.center),
    lines: list(raw.lines, 'albaranes').map((item) => {
      const line = object(item, 'un albarán')
      return {
        id: required(line.id, 'el identificador de un albarán'), ref: text(line.ref),
        amount: integerOrNull(line.amount, 'el importe de un albarán'),
      }
    }),
  }
}

const readInvoice = (value: unknown): Invoice => {
  const raw = object(value, 'una factura')
  const number = text(raw.number)
  const name = `la factura ${number || 'sin número'}`
  const status = raw.status === 'issued' ? 'issued' : raw.status === 'draft' ? 'draft' : null
  if (!status) throw damaged(`el estado de ${name} no es válido`)
  const date = required(raw.date, `la fecha de ${name}`)
  if (!isValidDate(date)) throw damaged(`la fecha de ${name} no es válida`)
  const client = readSnapshotClient(raw.client)
  const issuer = raw.issuer ? readIssuer(raw.issuer) : null
  if (status === 'issued' && (!client || !issuer || !number)) throw damaged(`a ${name} le faltan datos`)
  const rectifies = raw.rectifies ? object(raw.rectifies, 'una rectificación') : null
  return {
    id: required(raw.id, 'el identificador de una factura'), status, number, date, client, issuer,
    seriesId: required(raw.seriesId, `la serie de ${name}`),
    numberMode: raw.numberMode === 'manual' ? 'manual' : 'auto',
    clientId: textOrNull(raw.clientId), paymentTerms: text(raw.paymentTerms),
    reference: text(raw.reference), concept: text(raw.concept),
    sections: list(raw.sections, 'centros').map(readSection), tax: readTax(raw.tax),
    handling: integerOrNull(raw.handling, 'la manipulación'),
    shipping: integerOrNull(raw.shipping, 'el envío'),
    adjustments: list(raw.adjustments, 'ajustes').map(readAdjustment),
    paymentText: textOrNull(raw.paymentText), thanksText: textOrNull(raw.thanksText),
    rectifies: rectifies && {
      invoiceId: text(rectifies.invoiceId), number: text(rectifies.number),
      date: text(rectifies.date), reason: text(rectifies.reason),
    },
    createdAt: text(raw.createdAt), updatedAt: text(raw.updatedAt), issuedAt: textOrNull(raw.issuedAt),
  }
}

const readLogo = (value: unknown): Logo => {
  const raw = object(value, 'un logotipo')
  const dataUrl = required(raw.dataUrl, 'la imagen de un logotipo')
  if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    throw damaged('un logotipo no es una imagen válida')
  }
  const width = Number(raw.width)
  const height = Number(raw.height)
  if (!(width > 0) || !(height > 0)) throw damaged('un logotipo no tiene tamaño')
  return { id: required(raw.id, 'el identificador de un logotipo'), dataUrl, width, height }
}

const readSettings = (value: unknown): Settings => {
  const raw = object(value, 'la configuración')
  const defaults = defaultSettings()
  const stored = list(raw.series, 'series').map((item): Series => {
    const series = object(item, 'una serie')
    const start = Number(series.start)
    const padding = Number(series.padding)
    return {
      id: required(series.id, 'el identificador de una serie'), name: text(series.name),
      prefix: text(series.prefix),
      start: Number.isSafeInteger(start) && start > 0 ? start : 1,
      padding: Number.isInteger(padding) && padding >= 1 && padding <= 10 ? padding : 4,
    }
  })
  const fuel = raw.fuelImport && typeof raw.fuelImport === 'object' ? raw.fuelImport as Raw : {}
  const clientIds = fuel.clientIds && typeof fuel.clientIds === 'object' ? fuel.clientIds as Raw : {}
  // Las copias anteriores a la importación de albaranes no traen `fuelImport`: se completa.
  return completeSettings({
    numberMode: raw.numberMode === 'manual' ? 'manual' : 'auto',
    series: defaults.series.map((base) => stored.find((item) => item.id === base.id) ?? base),
    defaultTax: readTax(raw.defaultTax), defaultClientId: textOrNull(raw.defaultClientId),
    lastBackupAt: textOrNull(raw.lastBackupAt), demo: raw.demo === true, business: raw.business === true,
    fuelImport: {
      clientIds: { DISA: textOrNull(clientIds.DISA), SHELL: textOrNull(clientIds.SHELL) },
      seriesId: text(fuel.seriesId),
    },
  })
}

/** Lanza un `BackupError` con un mensaje para el usuario si el archivo no se puede restaurar. */
export function parseBackup(content: string): Backup {
  const foreign = new BackupError('El archivo no es una copia de seguridad de esta aplicación.')
  let raw: Raw
  try {
    raw = JSON.parse(content) as Raw
  } catch {
    throw foreign
  }
  if (raw?.app !== APP) throw foreign
  if (raw.version !== VERSION) {
    throw new BackupError('La copia se creó con otra versión de la aplicación y no se puede leer aquí.')
  }
  const snapshot: Snapshot = {
    issuer: readIssuer(raw.issuer), settings: readSettings(raw.settings),
    clients: list(raw.clients, 'clientes').map(readClient),
    logos: list(raw.logos, 'logotipos').map(readLogo),
    invoices: list(raw.invoices, 'facturas').map(readInvoice),
  }
  const seen = new Set<string>()
  for (const { id, number, seriesId } of snapshot.invoices) {
    const keys = number ? [id, numberKey(seriesId, number)] : [id]
    if (keys.some((key) => seen.has(key))) throw damaged(`la factura ${number} aparece dos veces`)
    keys.forEach((key) => seen.add(key))
  }
  return { exportedAt: text(raw.exportedAt), snapshot }
}
