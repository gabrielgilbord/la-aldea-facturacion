/** Importe en céntimos enteros. `NaN` significa «el usuario ha escrito algo que no es un importe». */
export type Cents = number

export interface Issuer {
  name: string
  taxId: string
  address: string
  postalCode: string
  city: string
  province: string
  phone: string
  email: string
  logoId: string | null
  paymentText: string
  thanksText: string
  extraInfo: string
}

/** Los logotipos se guardan aparte para no duplicar la imagen en cada factura emitida. */
export interface Logo {
  id: string
  dataUrl: string
  width: number
  height: number
}

/** Datos fiscales del cliente que se imprimen en el documento. */
export interface ClientSnapshot {
  name: string
  taxId: string
  address: string
  postalCode: string
  city: string
  province: string
  country: string
}

export interface Client extends ClientSnapshot {
  id: string
  email: string
  phone: string
  paymentTerms: string
  /** Línea destacada bajo el nombre, p. ej. el establecimiento. */
  usualReference: string
  usualConcept: string
  usualCenter: string
  notes: string
  favorite: boolean
  createdAt: string
  updatedAt: string
}

export interface InvoiceLine {
  id: string
  /** Referencia sin la palabra ALBARÁN: se añade al componer el documento. */
  ref: string
  amount: Cents | null
}

export interface InvoiceSection {
  id: string
  center: string
  lines: InvoiceLine[]
}

/**
 * `pending`: nadie ha decidido todavía el tratamiento; impide finalizar.
 * `none`: decisión expresa de no mostrar impuesto.
 */
export type TaxMode = 'pending' | 'none' | 'percent' | 'amount'

export interface TaxConfig {
  mode: TaxMode
  label: string
  /** Centésimas de punto porcentual: 7 % = 700. */
  rate: number | null
  amount: Cents | null
  /** Si el porcentaje se aplica también a manipulación y envío. */
  includeCharges: boolean
}

export interface Adjustment {
  id: string
  label: string
  mode: 'percent' | 'amount'
  rate: number | null
  amount: Cents | null
}

export interface Rectification {
  invoiceId: string
  number: string
  date: string
  reason: string
}

export type InvoiceStatus = 'draft' | 'issued'
export type NumberMode = 'auto' | 'manual'

export interface Invoice {
  id: string
  status: InvoiceStatus
  seriesId: string
  number: string
  numberMode: NumberMode
  /** Fecha de emisión AAAA-MM-DD. */
  date: string
  clientId: string | null
  client: ClientSnapshot | null
  /** Copia congelada al finalizar; en borrador es `null` y se usan los datos actuales. */
  issuer: Issuer | null
  paymentTerms: string
  reference: string
  concept: string
  sections: InvoiceSection[]
  tax: TaxConfig
  handling: Cents | null
  shipping: Cents | null
  adjustments: Adjustment[]
  /** `null` = usar el texto del emisor. */
  paymentText: string | null
  thanksText: string | null
  rectifies: Rectification | null
  createdAt: string
  updatedAt: string
  issuedAt: string | null
}

export interface Series {
  id: string
  name: string
  prefix: string
  padding: number
  /** Primer número que el sistema puede proponer. */
  start: number
}

/** Importación de albaranes de gasolineras. */
export interface FuelImportSettings {
  /** Cliente al que se factura cada marca. Puede ser el mismo para las dos. */
  clientIds: { DISA: string | null; SHELL: string | null }
  /** Serie de las facturas que se generan. */
  seriesId: string
}

export interface Settings {
  fuelImport: FuelImportSettings
  numberMode: NumberMode
  series: Series[]
  defaultTax: TaxConfig
  defaultClientId: string | null
  lastBackupAt: string | null
  demo: boolean
  /** Ya se aplicaron los datos fijos de M La Aldea (ver domain/business.ts). */
  business: boolean
}

export const MAIN_SERIES = 'general'
export const RECTIFYING_SERIES = 'rectificativas'
export const FUEL_SERIES = 'gasolineras'
