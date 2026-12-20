import type { Cents } from '../types'

/** Marcas que se importan. La clave es estable; el nombre visible lo decide `stations.ts`. */
export type Brand = 'DISA' | 'SHELL'
export const BRANDS: readonly Brand[] = ['DISA', 'SHELL']
export const BRAND_NAMES: Record<Brand, string> = { DISA: 'DISA', SHELL: 'Shell' }

export type DocumentKind = 'albaran' | 'factura'

/** Milésimas de litro: `45,20 L` = 45200. Enteros, como los importes. */
export type Millilitres = number
/** Milésimas de euro por litro: `1,329 €/L` = 1329. */
export type MilliEuros = number

/** Confianza de 0 a 100. `MANUAL` = lo ha escrito o confirmado una persona. */
export type Confidence = number
export const MANUAL: Confidence = 100
/** Por debajo de este valor un campo se marca en rojo para revisarlo. */
export const DOUBTFUL_BELOW: Confidence = 85

export interface ReceiptTax {
  label: string
  /** Centésimas de punto: 7 % = 700, como en el resto de la aplicación. */
  rate: number | null
  amount: Cents | null
}

export interface ReceiptLine {
  product: string
  litres: Millilitres | null
  unitPrice: MilliEuros | null
  amount: Cents | null
  confidence: { product: Confidence; litres: Confidence; unitPrice: Confidence; amount: Confidence }
}

/** Campos de cabecera que llevan nivel de confianza propio. */
export type HeaderField = 'kind' | 'number' | 'date' | 'brand' | 'station' | 'plate' | 'base' | 'taxes' | 'total'

/** Lo extraído de un documento, ya validado contra el esquema. Es lo que se revisa y se corrige. */
export interface ReceiptData {
  kind: DocumentKind
  /** Número del albarán o de la factura del proveedor, tal como aparece. */
  number: string
  /** AAAA-MM-DD. */
  date: string
  brand: Brand | null
  /** Nombre de la estación tal como se ha leído o escrito; se normaliza al agrupar. */
  station: string
  plate: string
  lines: ReceiptLine[]
  base: Cents | null
  taxes: ReceiptTax[]
  total: Cents | null
  confidence: Record<HeaderField, Confidence>
}

export type ReceiptStatus = 'extracted' | 'failed' | 'invoiced' | 'discarded'

export interface Receipt {
  id: string
  /** Lote de subida: los que se suben a la vez se revisan juntos. */
  batchId: string
  fileName: string
  fileType: string
  /** SHA-256 del archivo original, para detectar la misma imagen subida dos veces. */
  fileHash: string
  status: ReceiptStatus
  /** Mensaje para el usuario si la extracción falló. */
  error: string
  /** Texto bruto leído, para poder comprobar a mano qué vio el OCR. */
  rawText: string
  /** Con qué se leyó: texto del PDF, OCR o a mano. */
  method: 'pdf-text' | 'ocr' | 'manual'
  data: ReceiptData
  invoiceId: string | null
  createdAt: string
  updatedAt: string
}
